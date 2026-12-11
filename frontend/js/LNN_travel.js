/**
 * 姓名：李南诺 | 学号：24002120324
 * 时间：2026-12-11 | 大模型：GLM-5.3-Flash
 * 说明：AI 旅行规划师页面逻辑——状态灯检测 / 行程方案生成（Markdown 渲染）/
 *       打包清单生成（勾选进度条）/ 复制链接 / 方案复制与 .md 下载导出 /
 *       历史方案（localStorage 最近 5 次）/ 打包清单复制导出，
 *       全部请求与响应输出到控制台
 */

// ==================== 工具函数 ====================

// HTML 转义（防注入，先转义再做 Markdown 替换）
function LNN_escapeHtml(LNN_str) {
  return String(LNN_str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// 行内 Markdown：**粗体**
function LNN_inlineMd(LNN_text) {
  return LNN_text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
}

// 轻量 Markdown 渲染：先转义，支持 ## / ### 标题、**粗体**、无序/有序列表、表格、段落
function LNN_mdToHtml(LNN_md) {
  const LNN_lines = LNN_escapeHtml(String(LNN_md || '')).replace(/\r\n/g, '\n').split('\n');
  const LNN_out = [];
  let LNN_listType = null; // 'ul' | 'ol'
  let LNN_tableRows = [];

  const LNN_closeList = function () {
    if (LNN_listType) {
      LNN_out.push('</' + LNN_listType + '>');
      LNN_listType = null;
    }
  };

  // 表格缓冲落盘：|a|b| 行 + 分隔行则渲染 thead/tbody，否则当普通行
  const LNN_flushTable = function () {
    if (!LNN_tableRows.length) return;
    const LNN_rows = LNN_tableRows.slice();
    LNN_tableRows = [];
    const LNN_cells = function (LNN_line) {
      return LNN_line.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map(function (s) { return s.trim(); });
    };
    const LNN_isSep = function (LNN_arr) {
      return LNN_arr.length > 0 && LNN_arr.every(function (c) { return /^:?-{2,}:?$/.test(c) || c === ''; });
    };
    if (LNN_rows.length > 1 && LNN_isSep(LNN_cells(LNN_rows[1]))) {
      let LNN_html = '<table class="LNN_tv_md_table"><thead><tr>';
      LNN_cells(LNN_rows[0]).forEach(function (c) { LNN_html += '<th>' + LNN_inlineMd(c) + '</th>'; });
      LNN_html += '</tr></thead><tbody>';
      for (let LNN_i = 2; LNN_i < LNN_rows.length; LNN_i++) {
        LNN_html += '<tr>' + LNN_cells(LNN_rows[LNN_i]).map(function (c) { return '<td>' + LNN_inlineMd(c) + '</td>'; }).join('') + '</tr>';
      }
      LNN_html += '</tbody></table>';
      LNN_out.push(LNN_html);
    } else {
      LNN_rows.forEach(function (LNN_line) {
        LNN_out.push('<p>' + LNN_inlineMd(LNN_cells(LNN_line).join(' · ')) + '</p>');
      });
    }
  };

  let LNN_m;
  LNN_lines.forEach(function (LNN_raw) {
    const LNN_line = LNN_raw.trim();
    if (/^\|.*\|/.test(LNN_line)) {
      LNN_closeList();
      LNN_tableRows.push(LNN_line);
      return;
    }
    LNN_flushTable();
    if (!LNN_line) { LNN_closeList(); return; }
    if ((LNN_m = LNN_line.match(/^###\s+(.+)$/))) {
      LNN_closeList();
      LNN_out.push('<h4>' + LNN_inlineMd(LNN_m[1]) + '</h4>');
      return;
    }
    if ((LNN_m = LNN_line.match(/^##\s+(.+)$/))) {
      LNN_closeList();
      LNN_out.push('<h3>' + LNN_inlineMd(LNN_m[1]) + '</h3>');
      return;
    }
    if ((LNN_m = LNN_line.match(/^[-*]\s+(.+)$/))) {
      if (LNN_listType !== 'ul') { LNN_closeList(); LNN_out.push('<ul>'); LNN_listType = 'ul'; }
      LNN_out.push('<li>' + LNN_inlineMd(LNN_m[1]) + '</li>');
      return;
    }
    if ((LNN_m = LNN_line.match(/^\d+[.、]\s+(.+)$/))) {
      if (LNN_listType !== 'ol') { LNN_closeList(); LNN_out.push('<ol>'); LNN_listType = 'ol'; }
      LNN_out.push('<li>' + LNN_inlineMd(LNN_m[1]) + '</li>');
      return;
    }
    LNN_closeList();
    LNN_out.push('<p>' + LNN_inlineMd(LNN_line) + '</p>');
  });
  LNN_flushTable();
  LNN_closeList();
  return LNN_out.join('');
}

// 轻提示 toast
let LNN_toastTimer = null;
function LNN_toast(LNN_msg) {
  const LNN_el = document.getElementById('LNN_tv_toast');
  LNN_el.textContent = LNN_msg;
  LNN_el.classList.remove('LNN_tv_hidden');
  clearTimeout(LNN_toastTimer);
  LNN_toastTimer = setTimeout(function () { LNN_el.classList.add('LNN_tv_hidden'); }, 2200);
}

// POST JSON 并输出到控制台
async function LNN_postJson(LNN_url, LNN_body) {
  console.log('[LNN_travel] 发送请求：' + LNN_url, LNN_body);
  const LNN_resp = await fetch(LNN_url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(LNN_body)
  });
  const LNN_json = await LNN_resp.json().catch(function () {
    return { code: 1, msg: '响应解析失败（HTTP ' + LNN_resp.status + '）', data: null };
  });
  console.log('[LNN_travel] ' + LNN_url + ' 响应：', LNN_json);
  return LNN_json;
}

// ==================== 状态灯 ====================

function LNN_setStatus(LNN_type, LNN_text) {
  const LNN_pill = document.getElementById('LNN_tv_status_pill');
  document.getElementById('LNN_tv_status_text').textContent = LNN_text;
  LNN_pill.classList.remove('LNN_tv_status_idle', 'LNN_tv_status_ok', 'LNN_tv_status_error');
  LNN_pill.classList.add('LNN_tv_status_' + LNN_type);
}

async function LNN_checkStatus() {
  try {
    const LNN_resp = await fetch('/api/travel/status');
    const LNN_json = await LNN_resp.json();
    console.log('[LNN_travel] /api/travel/status 响应：', LNN_json);
    if (LNN_json.code === 0 && LNN_json.data && LNN_json.data.connected) {
      LNN_setStatus('ok', '已连接智谱 AI');
    } else if (LNN_json.code === 0 && LNN_json.data && LNN_json.data.configured === false) {
      LNN_setStatus('idle', '静态演示 · AI 功能需本地运行 node app.js');
    } else {
      const LNN_reason = (LNN_json.data && LNN_json.data.msg) || LNN_json.msg || '未知原因';
      console.error('[LNN_travel] 连接失败：' + LNN_reason);
      LNN_setStatus('error', '连接失败：' + LNN_reason);
    }
  } catch (LNN_err) {
    console.error('[LNN_travel] 状态检测失败（服务未启动？）：', LNN_err);
    LNN_setStatus('idle', '静态演示 · AI 功能需本地运行 node app.js');
  }
}

// ==================== ⓪ 复制链接 ====================

async function LNN_copyLink() {
  const LNN_url = 'https://open.bigmodel.cn/';
  try {
    await navigator.clipboard.writeText(LNN_url);
    console.log('[LNN_travel] 链接已复制：' + LNN_url);
    LNN_toast('✅ 链接已复制：' + LNN_url);
  } catch (LNN_err) {
    console.error('[LNN_travel] 复制失败：', LNN_err);
    LNN_toast('❌ 复制失败，请手动复制地址栏链接');
  }
}

// ==================== ① 行程方案导出（复制 / 下载 .md） ====================

// 当前方案状态：行程生成成功或点击历史 chip 时更新，供导出按钮使用
let LNN_currentPlan = null;

async function LNN_copyPlan() {
  if (!LNN_currentPlan || !LNN_currentPlan.plan) {
    LNN_toast('⚠️ 请先生成行程方案');
    return;
  }
  try {
    await navigator.clipboard.writeText(LNN_currentPlan.plan);
    console.log('[LNN_travel] 行程方案 Markdown 已复制（' + LNN_currentPlan.plan.length + ' 字符）：', LNN_currentPlan);
    LNN_toast('✅ 行程方案已复制到剪贴板');
  } catch (LNN_err) {
    console.error('[LNN_travel] 复制行程方案失败：', LNN_err);
    LNN_toast('❌ 复制失败，请检查浏览器剪贴板权限');
  }
}

function LNN_downloadPlan() {
  if (!LNN_currentPlan || !LNN_currentPlan.plan) {
    LNN_toast('⚠️ 请先生成行程方案');
    return;
  }
  const LNN_p = LNN_currentPlan;
  // 头部生成信息行：目的地/天数/人群/主题/时间/模型
  const LNN_header = '> 生成信息：目的地 ' + LNN_p.destination + ' · ' + LNN_p.days + ' 天 · 人群 '
    + (LNN_p.group || '未指定') + ' · 主题 ' + (LNN_p.theme || '未指定')
    + ' · 生成时间 ' + LNN_p.time + ' · 模型 ' + (LNN_p.model || 'glm-4-flash') + '\n\n';
  const LNN_content = LNN_header + LNN_p.plan;
  const LNN_blob = new Blob([LNN_content], { type: 'text/markdown;charset=utf-8' });
  const LNN_url = URL.createObjectURL(LNN_blob);
  const LNN_a = document.createElement('a');
  const LNN_filename = 'LNN-行程-' + LNN_p.destination + '-' + LNN_p.days + '天.md';
  LNN_a.href = LNN_url;
  LNN_a.download = LNN_filename;
  document.body.appendChild(LNN_a);
  LNN_a.click();
  document.body.removeChild(LNN_a);
  URL.revokeObjectURL(LNN_url);
  console.log('[LNN_travel] 行程方案已下载：' + LNN_filename + '（共 ' + LNN_content.length + ' 字符）', LNN_p);
  LNN_toast('✅ 已下载 ' + LNN_filename);
}

// ==================== ① 历史方案（localStorage 最近 5 次） ====================

const LNN_HISTORY_KEY = 'LNN_travel_history';
const LNN_HISTORY_MAX = 5;

function LNN_loadHistory() {
  try {
    const LNN_arr = JSON.parse(localStorage.getItem(LNN_HISTORY_KEY) || '[]');
    if (!Array.isArray(LNN_arr)) return [];
    return LNN_arr.filter(function (LNN_it) { return LNN_it && LNN_it.plan && LNN_it.destination; }).slice(0, LNN_HISTORY_MAX);
  } catch (LNN_err) {
    console.error('[LNN_travel] 历史方案读取失败：', LNN_err);
    return [];
  }
}

function LNN_saveHistory(LNN_item) {
  const LNN_list = LNN_loadHistory();
  LNN_list.unshift(LNN_item); // 新的在前
  if (LNN_list.length > LNN_HISTORY_MAX) LNN_list.length = LNN_HISTORY_MAX; // 超出删除最旧
  try {
    localStorage.setItem(LNN_HISTORY_KEY, JSON.stringify(LNN_list));
    console.log('[LNN_travel] 历史方案已保存（' + LNN_list.length + '/' + LNN_HISTORY_MAX + '）：' + LNN_item.destination + ' · ' + LNN_item.days + '天');
  } catch (LNN_err) {
    console.error('[LNN_travel] 历史方案保存失败：', LNN_err);
  }
  LNN_renderHistory();
}

// 超长截断
function LNN_truncate(LNN_s, LNN_n) {
  LNN_s = String(LNN_s || '');
  return LNN_s.length > LNN_n ? LNN_s.slice(0, LNN_n) + '…' : LNN_s;
}

function LNN_renderHistory() {
  const LNN_bar = document.getElementById('LNN_tv_history_bar');
  const LNN_box = document.getElementById('LNN_tv_history_chips');
  const LNN_list = LNN_loadHistory();
  LNN_box.innerHTML = '';
  if (!LNN_list.length) { LNN_bar.classList.add('LNN_tv_hidden'); return; } // 空态隐藏
  LNN_bar.classList.remove('LNN_tv_hidden');
  LNN_list.slice(0, 5).forEach(function (LNN_it, LNN_i) { // chip 最多 5 个
    const LNN_btn = document.createElement('button');
    LNN_btn.type = 'button';
    LNN_btn.className = 'LNN_tv_history_chip';
    LNN_btn.setAttribute('aria-label', '回看历史方案：' + LNN_it.destination + '，' + LNN_it.days + ' 天，生成于 ' + LNN_it.time);
    LNN_btn.title = LNN_it.destination + ' · ' + LNN_it.days + ' 天 · ' + (LNN_it.group || '') + ' · 生成于 ' + LNN_it.time;
    LNN_btn.textContent = LNN_truncate(LNN_it.destination, 6) + ' · ' + LNN_it.days + '天 · ' + LNN_it.time;
    LNN_btn.addEventListener('click', function () { LNN_viewHistory(LNN_i); });
    LNN_box.appendChild(LNN_btn);
  });
}

function LNN_viewHistory(LNN_idx) {
  const LNN_it = LNN_loadHistory()[LNN_idx];
  if (!LNN_it) return;
  LNN_currentPlan = LNN_it; // 回看后同样支持复制 / 下载
  document.getElementById('LNN_tv_plan_result').innerHTML = LNN_mdToHtml(LNN_it.plan);
  document.getElementById('LNN_tv_plan_result').classList.remove('LNN_tv_hidden');
  document.getElementById('LNN_tv_plan_result_head').classList.remove('LNN_tv_hidden');
  document.getElementById('LNN_tv_plan_loading').classList.add('LNN_tv_hidden');
  document.getElementById('LNN_tv_plan_meta').textContent = '🕘 历史方案回看 · 模型 ' + (LNN_it.model || 'glm-4-flash') + ' · 生成时间 ' + LNN_it.time;
  document.getElementById('LNN_tv_plan_meta').classList.remove('LNN_tv_hidden');
  console.log('[LNN_travel] 回看历史方案 #' + (LNN_idx + 1) + '：' + LNN_it.destination + ' · ' + LNN_it.days + '天 · ' + LNN_it.time, LNN_it);
  LNN_toast('🕘 已回看 ' + LNN_truncate(LNN_it.destination, 6) + ' 的行程方案');
  document.getElementById('LNN_tv_plan_result').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function LNN_clearHistory() {
  if (!confirm('确定清空全部历史方案吗？清空后不可恢复')) return;
  localStorage.removeItem(LNN_HISTORY_KEY);
  LNN_renderHistory();
  console.log('[LNN_travel] 历史方案已清空');
  LNN_toast('🗑️ 历史方案已清空');
}

// ==================== ② 打包清单复制导出 ====================

async function LNN_copyPackList() {
  if (!LNN_packItems.length) {
    LNN_toast('⚠️ 请先生成打包清单');
    return;
  }
  // 按分类组织成纯文本：证件：身份证、护照…
  const LNN_groups = {};
  const LNN_order = [];
  LNN_packItems.forEach(function (LNN_it) {
    if (!LNN_groups[LNN_it.category]) { LNN_groups[LNN_it.category] = []; LNN_order.push(LNN_it.category); }
    LNN_groups[LNN_it.category].push(LNN_it.item);
  });
  const LNN_dest = document.getElementById('LNN_tv_pack_dest').value.trim();
  const LNN_lines = ['🎒 打包清单' + (LNN_dest ? '（' + LNN_dest + '）' : '')];
  LNN_order.forEach(function (LNN_cat) {
    LNN_lines.push(LNN_cat + '：' + LNN_groups[LNN_cat].join('、'));
  });
  const LNN_text = LNN_lines.join('\n');
  try {
    await navigator.clipboard.writeText(LNN_text);
    console.log('[LNN_travel] 打包清单已复制为纯文本（' + LNN_text.length + ' 字符）：\n' + LNN_text);
    LNN_toast('✅ 打包清单已复制到剪贴板');
  } catch (LNN_err) {
    console.error('[LNN_travel] 复制打包清单失败：', LNN_err);
    LNN_toast('❌ 复制失败，请检查浏览器剪贴板权限');
  }
}

// ==================== ① AI 行程规划 ====================

const LNN_PLAN_STEPS = ['正在查询目的地信息…', '正在安排每日行程…', '正在核算预算…'];
let LNN_planStepTimer = null;

function LNN_showPlanLoading() {
  document.getElementById('LNN_tv_plan_loading').classList.remove('LNN_tv_hidden');
  document.getElementById('LNN_tv_plan_result').classList.add('LNN_tv_hidden');
  document.getElementById('LNN_tv_plan_result_head').classList.add('LNN_tv_hidden');
  document.getElementById('LNN_tv_plan_meta').classList.add('LNN_tv_hidden');
  let LNN_idx = 0;
  document.getElementById('LNN_tv_loading_text').textContent = LNN_PLAN_STEPS[0];
  clearInterval(LNN_planStepTimer);
  LNN_planStepTimer = setInterval(function () {
    LNN_idx = (LNN_idx + 1) % LNN_PLAN_STEPS.length;
    document.getElementById('LNN_tv_loading_text').textContent = LNN_PLAN_STEPS[LNN_idx];
  }, 3000);
}

function LNN_hidePlanLoading() {
  clearInterval(LNN_planStepTimer);
  document.getElementById('LNN_tv_plan_loading').classList.add('LNN_tv_hidden');
}

async function LNN_runPlan(LNN_ev) {
  LNN_ev.preventDefault();
  const LNN_destination = document.getElementById('LNN_tv_plan_dest').value.trim();
  const LNN_days = document.getElementById('LNN_tv_plan_days').value;
  const LNN_companion = document.getElementById('LNN_tv_plan_companion').value;
  const LNN_preference = document.getElementById('LNN_tv_plan_pref').value;
  const LNN_theme = document.getElementById('LNN_tv_plan_theme').value.trim();

  if (!LNN_destination) {
    LNN_toast('请先填写目的地');
    document.getElementById('LNN_tv_plan_dest').focus();
    return;
  }

  const LNN_btn = document.getElementById('LNN_tv_plan_btn');
  LNN_btn.disabled = true;
  LNN_btn.textContent = '⏳ 规划中…';
  LNN_showPlanLoading();

  try {
    const LNN_json = await LNN_postJson('/api/travel/plan', {
      destination: LNN_destination,
      days: parseInt(LNN_days, 10),
      companion: LNN_companion,
      preference: LNN_preference,
      theme: LNN_theme
    });

    if (LNN_json.code === 0 && LNN_json.data && LNN_json.data.plan) {
      // 记录当前方案并写入历史（成功才保存）
      LNN_currentPlan = {
        destination: LNN_destination,
        days: parseInt(LNN_days, 10),
        group: LNN_companion,
        theme: LNN_theme || LNN_preference,
        time: new Date().toTimeString().slice(0, 5),
        plan: LNN_json.data.plan,
        model: LNN_json.data.model || 'glm-4-flash'
      };
      LNN_saveHistory(LNN_currentPlan);
      document.getElementById('LNN_tv_plan_result').innerHTML = LNN_mdToHtml(LNN_json.data.plan);
      document.getElementById('LNN_tv_plan_result').classList.remove('LNN_tv_hidden');
      document.getElementById('LNN_tv_plan_result_head').classList.remove('LNN_tv_hidden');
      const LNN_usage = LNN_json.data.usage;
      let LNN_metaText = '🤖 模型：' + (LNN_json.data.model || 'glm-4-flash') + ' · 耗时 ' + LNN_json.data.elapsed + ' 秒';
      if (LNN_usage && LNN_usage.total_tokens) {
        LNN_metaText += ' · 🎫 tokens: ' + LNN_usage.total_tokens
          + '（输入 ' + (LNN_usage.prompt_tokens || 0) + ' / 输出 ' + (LNN_usage.completion_tokens || 0) + '）';
      }
      document.getElementById('LNN_tv_plan_meta').textContent = LNN_metaText;
      document.getElementById('LNN_tv_plan_meta').classList.remove('LNN_tv_hidden');
    } else {
      console.error('[LNN_travel] 行程规划失败：' + LNN_json.msg);
      LNN_currentPlan = null;
      document.getElementById('LNN_tv_plan_result_head').classList.add('LNN_tv_hidden');
      document.getElementById('LNN_tv_plan_result').innerHTML =
        '<div class="LNN_tv_error_card">❌ ' + LNN_escapeHtml(LNN_json.msg || '生成失败，请稍后重试') + '</div>';
      document.getElementById('LNN_tv_plan_result').classList.remove('LNN_tv_hidden');
    }
  } catch (LNN_err) {
    console.error('[LNN_travel] 行程规划请求异常：', LNN_err);
    document.getElementById('LNN_tv_plan_result').innerHTML =
      '<div class="LNN_tv_error_card">❌ 网络异常：' + LNN_escapeHtml(LNN_err.message) + '（请确认已本地运行 node app.js）</div>';
    document.getElementById('LNN_tv_plan_result').classList.remove('LNN_tv_hidden');
  } finally {
    LNN_hidePlanLoading();
    LNN_btn.disabled = false;
    LNN_btn.textContent = '✈️ 生成行程方案';
  }
}

// ==================== ② 打包清单 ====================

let LNN_packItems = [];
let LNN_packFallback = false;

// 按 category 分组渲染复选框列表
function LNN_renderPackItems() {
  const LNN_groups = [];
  LNN_packItems.forEach(function (LNN_it) {
    let LNN_g = null;
    for (let LNN_i = 0; LNN_i < LNN_groups.length; LNN_i++) {
      if (LNN_groups[LNN_i].category === LNN_it.category) { LNN_g = LNN_groups[LNN_i]; break; }
    }
    if (!LNN_g) { LNN_g = { category: LNN_it.category, list: [] }; LNN_groups.push(LNN_g); }
    LNN_g.list.push(LNN_it);
  });

  let LNN_html = LNN_packFallback ? '<div class="LNN_tv_fallback_tag">⚠️ AI 未返回结果，以下为内置兜底清单</div>' : '';
  LNN_html += '<div class="LNN_tv_pack_result_inner" style="display:contents">';
  LNN_groups.forEach(function (LNN_g) {
    LNN_html += '<div class="LNN_tv_pack_group"><h4 class="LNN_tv_pack_cat">' + LNN_escapeHtml(LNN_g.category) + '</h4>';
    LNN_g.list.forEach(function (LNN_it, LNN_i) {
      LNN_html += '<label class="LNN_tv_pack_item">'
        + '<input type="checkbox" class="LNN_tv_pack_check" data-LNN-idx="' + LNN_i + '">'
        + '<span class="LNN_tv_pack_name">' + LNN_escapeHtml(LNN_it.item) + '</span>'
        + (LNN_it.note ? '<span class="LNN_tv_pack_note">' + LNN_escapeHtml(LNN_it.note) + '</span>' : '')
        + '</label>';
    });
    LNN_html += '</div>';
  });
  LNN_html += '</div>';

  const LNN_box = document.getElementById('LNN_tv_pack_result');
  LNN_box.innerHTML = LNN_html;
  LNN_box.classList.remove('LNN_tv_hidden');
  document.getElementById('LNN_tv_pack_result_head').classList.remove('LNN_tv_hidden');
  document.getElementById('LNN_tv_pack_progress_wrap').classList.remove('LNN_tv_hidden');
  LNN_updatePackProgress();
}

// 勾选进度实时更新
function LNN_updatePackProgress() {
  const LNN_checks = document.querySelectorAll('.LNN_tv_pack_check');
  let LNN_done = 0;
  LNN_checks.forEach(function (c) { if (c.checked) LNN_done++; });
  const LNN_total = LNN_checks.length;
  document.getElementById('LNN_tv_pack_progress_text').textContent = '已打包 ' + LNN_done + '/' + LNN_total;
  const LNN_pct = LNN_total ? Math.round(LNN_done / LNN_total * 100) : 0;
  document.getElementById('LNN_tv_pack_bar_fill').style.width = LNN_pct + '%';
}

async function LNN_runPack(LNN_ev) {
  LNN_ev.preventDefault();
  const LNN_destination = document.getElementById('LNN_tv_pack_dest').value.trim();
  const LNN_days = document.getElementById('LNN_tv_pack_days').value;
  const LNN_season = document.getElementById('LNN_tv_pack_season').value;
  const LNN_style = document.getElementById('LNN_tv_pack_style').value;

  if (!LNN_destination) {
    LNN_toast('请先填写目的地');
    document.getElementById('LNN_tv_pack_dest').focus();
    return;
  }

  const LNN_btn = document.getElementById('LNN_tv_pack_btn');
  LNN_btn.disabled = true;
  LNN_btn.textContent = '⏳ 清单生成中…';

  try {
    const LNN_json = await LNN_postJson('/api/travel/pack', {
      destination: LNN_destination,
      days: parseInt(LNN_days, 10),
      season: LNN_season,
      travelStyle: LNN_style
    });

    if (LNN_json.code === 0 && LNN_json.data && LNN_json.data.items && LNN_json.data.items.length) {
      LNN_packItems = LNN_json.data.items;
      LNN_packFallback = !!LNN_json.data.fallback;
      if (LNN_packFallback) console.error('[LNN_travel] 打包清单为兜底数据（AI 未配置或解析失败）');
      LNN_renderPackItems();
    } else {
      console.error('[LNN_travel] 打包清单失败：' + LNN_json.msg);
      LNN_toast('❌ ' + (LNN_json.msg || '生成失败，请稍后重试'));
    }
  } catch (LNN_err) {
    console.error('[LNN_travel] 打包清单请求异常：', LNN_err);
    LNN_toast('❌ 网络异常，请确认已本地运行 node app.js');
  } finally {
    LNN_btn.disabled = false;
    LNN_btn.textContent = '🎒 生成打包清单';
  }
}

// ==================== 初始化 ====================

document.addEventListener('DOMContentLoaded', function () {
  LNN_checkStatus();
  LNN_renderHistory(); // 恢复历史方案 chip 条

  document.getElementById('LNN_tv_copy_link').addEventListener('click', LNN_copyLink);
  document.getElementById('LNN_tv_plan_form').addEventListener('submit', LNN_runPlan);
  document.getElementById('LNN_tv_pack_form').addEventListener('submit', LNN_runPack);
  document.getElementById('LNN_tv_copy_plan').addEventListener('click', LNN_copyPlan);
  document.getElementById('LNN_tv_download_plan').addEventListener('click', LNN_downloadPlan);
  document.getElementById('LNN_tv_history_clear').addEventListener('click', LNN_clearHistory);
  document.getElementById('LNN_tv_copy_pack').addEventListener('click', LNN_copyPackList);

  // 打包清单勾选（事件委托，动态渲染的复选框也能响应）
  document.getElementById('LNN_tv_pack_result').addEventListener('change', function (LNN_ev) {
    if (LNN_ev.target && LNN_ev.target.classList.contains('LNN_tv_pack_check')) {
      LNN_updatePackProgress();
    }
  });
});
