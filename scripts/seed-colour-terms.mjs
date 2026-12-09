#!/usr/bin/env node
/**
 * 把内置的中文→英文颜色对照写入 colour_terms 词库。
 *   npm run colour:seed
 *
 * 需要先执行 supabase/38-colour-glossary.sql。
 */

import { loadEnv, connectAdmin, out, die } from './cli-common.mjs'
import { CHINESE_COLOURS } from '../src/data/colourMap.js'

loadEnv()
const { supabase } = await connectAdmin()

const rows = Object.entries(CHINESE_COLOURS).map(([zh, en]) => ({ zh, en }))
const { error } = await supabase.from('colour_terms').upsert(rows, { onConflict: 'zh' })
if (error) die(error.message)

const { count } = await supabase.from('colour_terms').select('*', { count: 'exact', head: true })
out(`✓ 词库已写入 ${rows.length} 条，当前共 ${count ?? '?'} 条。`)
