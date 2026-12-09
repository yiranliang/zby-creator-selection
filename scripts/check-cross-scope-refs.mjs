#!/usr/bin/env node
/**
 * check-cross-scope-refs.mjs
 *
 * 拦住「兄弟组件引用了父组件作用域的变量」这类白屏 bug。
 *
 * 典型：ProductEditor.jsx 里 DealSection 写了 `product?.sku`，
 * 但 `product` 只是主组件 ProductEditor 的 prop。`vite build` 不看作用域，
 * 旧检查脚本也只查"文件里有没有声明"，于是它一路通过，直到有人点开
 * 带秒杀档期的商品才整页崩掉。
 *
 * 做法：按顶层函数（组件）划分作用域，收集各自的绑定名与引用名；
 * 如果某个引用只绑定在**另一个**顶层函数里，报错。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { parse } from '@babel/parser'

const ROOT = process.cwd()
const SRC = join(ROOT, 'src')

const files = []
const walk = (dir) => {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) walk(full)
    else if (/\.(js|jsx|mjs)$/.test(entry)) files.push(full)
  }
}
walk(SRC)

const GLOBALS = new Set([
  'window', 'document', 'localStorage', 'sessionStorage', 'navigator', 'location',
  'history', 'console', 'Math', 'JSON', 'Date', 'Map', 'Set', 'Array', 'Object',
  'String', 'Number', 'Boolean', 'Promise', 'Error', 'RegExp', 'Intl', 'URL',
  'URLSearchParams', 'FormData', 'Blob', 'File', 'FileReader', 'Image', 'Event',
  'CustomEvent', 'MutationObserver', 'IntersectionObserver', 'ResizeObserver',
  'HTMLElement', 'Node', 'AbortController', 'TextEncoder', 'TextDecoder',
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame',
  'cancelAnimationFrame', 'queueMicrotask', 'structuredClone', 'performance', 'crypto',
  'fetch', 'parseInt', 'parseFloat', 'isNaN', 'encodeURIComponent', 'decodeURIComponent',
  'alert', 'confirm', 'prompt', 'matchMedia', 'getComputedStyle', 'scrollTo',
  'undefined', 'NaN', 'Infinity', 'globalThis', 'arguments',
])

const isFunction = (node) =>
  node &&
  (node.type === 'FunctionDeclaration' ||
    node.type === 'FunctionExpression' ||
    node.type === 'ArrowFunctionExpression')

/** 收集一个函数体内部声明的所有名字（含嵌套函数的参数/局部变量）。 */
function collectBindings(fn) {
  const names = new Set()
  const addPattern = (node) => {
    if (!node) return
    switch (node.type) {
      case 'Identifier':
        names.add(node.name)
        break
      case 'ObjectPattern':
        for (const prop of node.properties) addPattern(prop.type === 'RestElement' ? prop.argument : prop.value)
        break
      case 'ArrayPattern':
        for (const element of node.elements) addPattern(element)
        break
      case 'AssignmentPattern':
        addPattern(node.left)
        break
      case 'RestElement':
        addPattern(node.argument)
        break
      default:
        break
    }
  }

  for (const param of fn.params || []) addPattern(param)

  const visit = (node) => {
    if (!node) return
    switch (node.type) {
      case 'VariableDeclaration':
        for (const decl of node.declarations) addPattern(decl.id)
        break
      case 'FunctionDeclaration':
      case 'ClassDeclaration':
        if (node.id) names.add(node.id.name)
        for (const param of node.params || []) addPattern(param)
        break
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
        for (const param of node.params || []) addPattern(param)
        break
      case 'CatchClause':
        addPattern(node.param)
        break
      default:
        break
    }
    for (const key of Object.keys(node)) {
      if (key === 'loc' || key === 'start' || key === 'end' || key === 'leadingComments' || key === 'trailingComments') continue
      const value = node[key]
      if (Array.isArray(value)) value.forEach((child) => child && typeof child.type === 'string' && visit(child))
      else if (value && typeof value.type === 'string') visit(value)
    }
  }

  for (const param of fn.params || []) {
    if (param.type === 'AssignmentPattern' && isFunction(param.right)) visit(param.right.body)
  }
  visit(fn.body)
  return names
}

/** 收集函数体里引用到的名字（跳过属性名、对象键、JSX 属性名等）。 */
function collectUses(fn) {
  const used = new Set()

  const addName = (node) => {
    if (node?.type === 'JSXIdentifier') {
      if (!/^[a-z]/.test(node.name)) used.add(node.name)
      return
    }
    if (node?.type === 'Identifier') used.add(node.name)
  }

  const visit = (node, parent, key) => {
    if (!node) return
    switch (node.type) {
      case 'Identifier':
        if (
          (parent?.type === 'MemberExpression' || parent?.type === 'OptionalMemberExpression') &&
          key === 'property' &&
          !parent.computed
        ) return
        if (parent?.type === 'ObjectProperty' && key === 'key' && !parent.computed) return
        if (parent?.type === 'LabeledStatement') return
        used.add(node.name)
        return
      case 'JSXIdentifier':
        if (parent?.type === 'JSXAttribute') return
        if (parent?.type === 'JSXOpeningElement' || parent?.type === 'JSXClosingElement') addName(node)
        return
      default:
        break
    }
    for (const childKey of Object.keys(node)) {
      if (['loc', 'start', 'end', 'leadingComments', 'trailingComments'].includes(childKey)) continue
      const value = node[childKey]
      if (Array.isArray(value)) value.forEach((child) => child && typeof child.type === 'string' && visit(child, node, childKey))
      else if (value && typeof value.type === 'string') visit(value, node, childKey)
    }
  }

  visit(fn.body, fn, 'body')
  return used
}

/* 收集文件顶层的绑定：imports + 顶层 var/function/class。 */
function moduleBindings(ast) {
  const names = new Set()
  for (const node of ast.program.body) {
    if (node.type === 'ImportDeclaration') {
      for (const spec of node.specifiers) names.add(spec.local.name)
    } else if (node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') {
      if (node.id) names.add(node.id.name)
    } else if (node.type === 'VariableDeclaration') {
      for (const decl of node.declarations) {
        const add = (pattern) => {
          if (!pattern) return
          if (pattern.type === 'Identifier') names.add(pattern.name)
          else if (pattern.type === 'ObjectPattern') pattern.properties.forEach((p) => add(p.type === 'RestElement' ? p.argument : p.value))
          else if (pattern.type === 'ArrayPattern') pattern.elements.forEach(add)
          else if (pattern.type === 'AssignmentPattern') add(pattern.left)
        }
        add(decl.id)
      }
    }
  }
  return names
}

/** 顶层函数（含 const Comp = () => …）。 */
function topFunctions(ast) {
  const list = []
  for (const node of ast.program.body) {
    if (node.type === 'FunctionDeclaration' && node.id) {
      list.push({ name: node.id.name, node })
    } else if (node.type === 'VariableDeclaration') {
      for (const decl of node.declarations) {
        if (isFunction(decl.init) && decl.id.type === 'Identifier') {
          list.push({ name: decl.id.name, node: decl.init })
        }
      }
    }
  }
  return list
}

const problems = []

for (const file of files) {
  const rel = relative(ROOT, file).replace(/\\/g, '/')
  const source = readFileSync(file, 'utf8')
  let ast
  try {
    ast = parse(source, {
      sourceType: 'module',
      plugins: ['jsx', 'classProperties', 'objectRestSpread', 'optionalChaining', 'nullishCoalescingOperator'],
      errorRecovery: true,
    })
  } catch {
    continue
  }

  const moduleNames = moduleBindings(ast)
  const functions = topFunctions(ast)
  if (!functions.length) continue

  const scopes = functions.map((entry) => ({
    name: entry.name,
    line: entry.node.loc?.start.line || 0,
    bindings: collectBindings(entry.node),
    uses: collectUses(entry.node),
  }))

  for (const scope of scopes) {
    for (const name of scope.uses) {
      if (scope.bindings.has(name) || moduleNames.has(name) || GLOBALS.has(name)) continue
      const owner = scopes.find((other) => other !== scope && other.bindings.has(name))
      if (!owner) continue
      problems.push(
        `${rel}:${scope.line} 「${scope.name}」引用了「${name}」—— 它只声明在 ${owner.name}（第 ${owner.line} 行）里`,
      )
    }
  }
}

if (problems.length) {
  console.error(`✗ ${problems.length} 处跨作用域引用：\n`)
  for (const line of [...new Set(problems)]) console.error(`  ${line}`)
  console.error('\n兄弟组件不能读父组件的局部变量；把值通过 props 传进去。')
  process.exit(1)
}

console.log(`✓ no cross-scope references (${files.length} files)`)
