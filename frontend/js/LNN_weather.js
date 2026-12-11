/**
 * 姓名：李南诺 | 学号：24002120324
 * 时间：2026-11-25 | 大模型：GLM-5.3-Flash
 * 说明：准点天气 App 页交互——Tab 切换、气象问答（RAG）、知识库上传（XHR 进度条）/列表/删除
 */

const LNN_tabAsk = document.getElementById('LNN_tab_ask');
const LNN_tabKb = document.getElementById('LNN_tab_kb');
const LNN_panelAsk = document.getElementById('LNN_panel_ask');
const LNN_panelKb = document.getElementById('LNN_panel_kb');
const LNN_wxChatBox = document.getElementById('LNN_wx_chat_box');
const LNN_wxSessionsRow = document.getElementById('LNN_wx_sessions_row');
const LNN_wxSessionAdd = document.getElementById('LNN_wx_session_add');
const LNN_wxQuickChips = document.getElementById('LNN_wx_quick_chips');
const LNN_wxInput = document.getElementById('LNN_wx_input');
const LNN_wxSendBtn = document.getElementById('LNN_wx_send_btn');
const LNN_wxUploadArea = document.getElementById('LNN_wx_upload_area');
const LNN_wxFileInput = document.getElementById('LNN_wx_file_input');
const LNN_wxUploadText = document.getElementById('LNN_wx_upload_text');
const LNN_wxProgressWrap = document.getElementById('LNN_wx_progress_wrap');
const LNN_wxProgressName = document.getElementById('LNN_wx_progress_name');
const LNN_wxProgressPct = document.getElementById('LNN_wx_progress_pct');
const LNN_wxProgressFill = document.getElementById('LNN_wx_progress_fill');
const LNN_wxFileList = document.getElementById('LNN_wx_file_list');

let LNN_wxSending = false;
let LNN_wxUploading = false;

// ===== Tab 切换 =====
function LNN_switchTab(LNN_showAsk) {
  LNN_tabAsk.classList.toggle('LNN_wx_tab_active', LNN_showAsk);
  LNN_tabKb.classList.toggle('LNN_wx_tab_active', !LNN_showAsk);
  LNN_panelAsk.hidden = !LNN_showAsk;
  LNN_panelKb.hidden = LNN_showAsk;
}
LNN_tabAsk.addEventListener('click', () => LNN_switchTab(true));
LNN_tabKb.addEventListener('click', () => LNN_switchTab(false));

// ===== 知识库文件列表 =====
async function LNN_wxLoadFiles() {
  try {
    const LNN_resp = await fetch('/api/weather/files');
    const LNN_data = await LNN_resp.json();
    console.log('天气知识库文件列表：', LNN_data);
    if (LNN_data.code !== 0) {
      console.error('加载天气知识库文件列表失败：', LNN_data.msg);
      return;
    }
    LNN_wxRenderFiles(LNN_data.data.list);
  } catch (LNN_err) {
    console.error('加载天气知识库文件列表异常：', LNN_err);
  }
}

function LNN_wxRenderFiles(LNN_list) {
  if (!LNN_list || LNN_list.length === 0) {
    LNN_wxFileList.innerHTML = '<li class="LNN_wx_kb_empty">知识库暂无文件</li>';
    return;
  }
  const LNN_icons = { doc: '📄', docx: '📄', ppt: '📊', pptx: '📊', pdf: '📕', txt: '📝', md: '📝' };
  LNN_wxFileList.innerHTML = LNN_list.map(LNN_f =>
    '<li class="LNN_wx_file_item" data-id="' + LNN_f.file_id + '">' +
      '<span class="LNN_wx_file_icon">' + (LNN_icons[LNN_f.file_type] || '📁') + '</span>' +
      '<div class="LNN_wx_file_info">' +
        '<p class="LNN_wx_file_name" title="' + LNN_f.original_name + '">' + LNN_f.original_name + '</p>' +
        '<p class="LNN_wx_file_meta">' + LNN_f.file_type.toUpperCase() + ' · ' + (LNN_f.file_size / 1024).toFixed(1) + ' KB · ' + new Date(LNN_f.created_at).toLocaleString('zh-CN') + '</p>' +
        '<span class="LNN_wx_file_status">解析完成 · ' + LNN_f.chunk_count + ' 个文本块</span>' +
      '</div>' +
      '<button type="button" class="LNN_wx_delete_btn" data-id="' + LNN_f.file_id + '">删除</button>' +
    '</li>'
  ).join('');
}

// 删除文件（事件委托，confirm 确认）
LNN_wxFileList.addEventListener('click', async LNN_e => {
  const LNN_btn = LNN_e.target.closest('.LNN_wx_delete_btn');
  if (!LNN_btn) return;
  const LNN_fileId = LNN_btn.dataset.id;
  const LNN_item = LNN_btn.closest('.LNN_wx_file_item');
  const LNN_name = LNN_item.querySelector('.LNN_wx_file_name').textContent;
  if (!window.confirm('确定删除天气知识库文件「' + LNN_name + '」吗？删除后相关问答将无法使用。')) return;
  try {
    const LNN_resp = await fetch('/api/weather/files/' + LNN_fileId, { method: 'DELETE' });
    const LNN_data = await LNN_resp.json();
    console.log('删除天气知识库文件返回：', LNN_data);
    if (LNN_data.code === 0) {
      LNN_wxLoadFiles();
    } else {
      console.error('删除失败：', LNN_data.msg);
      window.alert('删除失败：' + LNN_data.msg);
    }
  } catch (LNN_err) {
    console.error('删除异常：', LNN_err);
    window.alert('删除异常，请查看控制台');
  }
});

// ===== 文件上传（XMLHttpRequest 真实进度条，支持多选逐个上传） =====
LNN_wxUploadArea.addEventListener('click', () => LNN_wxFileInput.click());

LNN_wxFileInput.addEventListener('change', () => {
  if (LNN_wxFileInput.files.length > 0) LNN_wxUploadSequence(Array.from(LNN_wxFileInput.files));
  LNN_wxFileInput.value = '';
});

['dragover', 'dragleave', 'drop'].forEach(LNN_evt => {
  LNN_wxUploadArea.addEventListener(LNN_evt, LNN_e => {
    LNN_e.preventDefault();
    if (LNN_evt === 'dragover') LNN_wxUploadArea.classList.add('LNN_wx_dragover');
    else LNN_wxUploadArea.classList.remove('LNN_wx_dragover');
    if (LNN_evt === 'drop' && LNN_e.dataTransfer.files.length > 0) {
      LNN_wxUploadSequence(Array.from(LNN_e.dataTransfer.files));
    }
  });
});

// 逐个顺序上传多个文件，进度条展示当前文件真实进度
function LNN_wxUploadSequence(LNN_files) {
  if (LNN_wxUploading) {
    window.alert('当前有文件正在上传，请稍候');
    return;
  }
  LNN_wxUploadOne(LNN_files, 0);
}

function LNN_wxUploadOne(LNN_files, LNN_idx) {
  if (LNN_idx >= LNN_files.length) {
    LNN_wxUploading = false;
    LNN_wxProgressWrap.hidden = true;
    LNN_wxUploadText.textContent = '点击或拖拽上传天气知识文件';
    return;
  }
  LNN_wxUploading = true;
  const LNN_file = LNN_files[LNN_idx];
  const LNN_suffix = LNN_files.length > 1 ? '（' + (LNN_idx + 1) + '/' + LNN_files.length + '）' : '';
  LNN_wxUploadText.innerHTML = '<span class="LNN_wx_uploading">正在上传「' + LNN_file.name + '」' + LNN_suffix + '…</span>';
  LNN_wxProgressWrap.hidden = false;
  LNN_wxProgressName.textContent = LNN_file.name;
  LNN_wxProgressPct.textContent = '0%';
  LNN_wxProgressFill.style.width = '0%';

  const LNN_xhr = new XMLHttpRequest();
  LNN_xhr.open('POST', '/api/weather/upload');
  LNN_xhr.upload.onprogress = LNN_e => {
    if (LNN_e.lengthComputable) {
      const LNN_pct = Math.round(LNN_e.loaded / LNN_e.total * 100);
      LNN_wxProgressPct.textContent = LNN_pct + '%';
      LNN_wxProgressFill.style.width = LNN_pct + '%';
    }
  };
  LNN_xhr.onload = () => {
    let LNN_data = null;
    try { LNN_data = JSON.parse(LNN_xhr.responseText); } catch (LNN_err) { /* 非 JSON 响应按异常处理 */ }
    console.log('天气知识库上传返回：', LNN_data);
    if (LNN_xhr.status === 200 && LNN_data && LNN_data.code === 0) {
      LNN_wxProgressPct.textContent = '100%';
      LNN_wxProgressFill.style.width = '100%';
      LNN_wxUploadText.textContent = '✅ ' + LNN_data.data.original_name + ' 解析完成 · ' + LNN_data.data.chunk_count + ' 个文本块';
      setTimeout(() => { LNN_wxUploadOne(LNN_files, LNN_idx + 1); }, 900);
      LNN_wxLoadFiles();
    } else {
      const LNN_msg = LNN_data ? LNN_data.msg : 'HTTP ' + LNN_xhr.status;
      console.error('上传失败：', LNN_msg);
      window.alert('上传失败：' + LNN_msg);
      LNN_wxUploadOne(LNN_files, LNN_idx + 1);
    }
  };
  LNN_xhr.onerror = () => {
    console.error('上传网络异常：', LNN_file.name);
    window.alert('上传网络异常，请查看控制台');
    LNN_wxUploadOne(LNN_files, LNN_idx + 1);
  };
  const LNN_form = new FormData();
  LNN_form.append('file', LNN_file);
  LNN_xhr.send(LNN_form);
}

// ===== 气象问答（多轮会话 + Markdown 渲染 + 发送中断） =====

// 会话状态与请求中断控制器
let LNN_wxSessions = [];
let LNN_wxCurrentSessionId = null;
let LNN_wxAbortCtrl = null;
let LNN_wxAborted = false;

// 欢迎气泡（切换会话 / 新建会话时恢复）
const LNN_WX_WELCOME_HTML =
  '<div class="LNN_wx_msg LNN_wx_msg_ai">' +
    '<div class="LNN_wx_avatar">点</div>' +
    '<div class="LNN_wx_bubble LNN_wx_bubble_ai">您好，我是准点天气的智能气象助手「点点」☀️<br>可以问我天气预警、生活指数、准点天气功能等话题哦～</div>' +
  '</div>';

// HTML 转义（含属性引号，气泡正文与会话标题通用）
function LNN_wxEscape(LNN_text) {
  return String(LNN_text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// 轻量 Markdown 渲染（手写，无第三方库）：先 HTML 转义，
// 再支持 ```代码块```（带语言标签头）/ `行内代码` / **粗体** / *斜体* / - 列表 / # ## ### 标题 / [text](url) 链接
function LNN_renderMarkdown(LNN_text) {
  // 1. HTML 转义，保证后续拼接安全
  let LNN_s = LNN_wxEscape(LNN_text);

  // 2. 围栏代码块先提取为占位符，避免内部被二次格式化
  const LNN_codeBlocks = [];
  LNN_s = LNN_s.replace(/```([^\n`]*)\n([\s\S]*?)```/g, function (LNN_m, LNN_lang, LNN_code) {
    LNN_codeBlocks.push({ lang: (LNN_lang || '').trim() || 'text', code: LNN_code.replace(/\n$/, '') });
    return '\n\u0000LNNCODE' + (LNN_codeBlocks.length - 1) + '\u0000\n';
  });

  // 3. 行内格式：`行内代码` → **粗体** → *斜体* → [text](url) 链接
  LNN_s = LNN_s.replace(/`([^`\n]+)`/g, '<code class="LNN_wx_code_inline">$1</code>');
  LNN_s = LNN_s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  LNN_s = LNN_s.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  LNN_s = LNN_s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+?)\)/g,
    '<a class="LNN_wx_md_link" href="$2" target="_blank" rel="noopener noreferrer">$1</a>');

  // 4. 逐行分块：标题 / 列表组 / 段落 / 代码块占位
  const LNN_lines = LNN_s.split('\n');
  let LNN_html = '';
  let LNN_listOpen = false;
  let LNN_para = [];
  const LNN_flushPara = function () {
    if (LNN_para.length) { LNN_html += '<p class="LNN_wx_md_p">' + LNN_para.join('<br>') + '</p>'; LNN_para = []; }
  };
  const LNN_closeList = function () {
    if (LNN_listOpen) { LNN_html += '</ul>'; LNN_listOpen = false; }
  };
  LNN_lines.forEach(function (LNN_raw) {
    const LNN_line = LNN_raw.trim();
    // 代码块占位符还原
    const LNN_codeMatch = LNN_line.match(/^\u0000LNNCODE(\d+)\u0000$/);
    if (LNN_codeMatch) {
      LNN_flushPara(); LNN_closeList();
      const LNN_b = LNN_codeBlocks[parseInt(LNN_codeMatch[1], 10)];
      LNN_html += '<div class="LNN_wx_code_block">' +
        '<div class="LNN_wx_code_lang">' + LNN_b.lang + '</div>' +
        '<pre class="LNN_wx_code_pre"><code>' + LNN_b.code + '</code></pre>' +
      '</div>';
      return;
    }
    // 空行 → 结束当前段落/列表
    if (!LNN_line) { LNN_flushPara(); LNN_closeList(); return; }
    // 标题 #/##/###（4~6 个 # 按 ### 渲染）
    const LNN_head = LNN_line.match(/^(#{1,6})\s+(.*)$/);
    if (LNN_head) {
      LNN_flushPara(); LNN_closeList();
      const LNN_level = Math.min(LNN_head[1].length, 3);
      LNN_html += '<div class="LNN_wx_md_h LNN_wx_md_h' + LNN_level + '">' + LNN_head[2] + '</div>';
      return;
    }
    // 无序列表 - xxx
    if (/^-\s+/.test(LNN_line)) {
      LNN_flushPara();
      if (!LNN_listOpen) { LNN_html += '<ul class="LNN_wx_md_ul">'; LNN_listOpen = true; }
      LNN_html += '<li>' + LNN_line.replace(/^-\s+/, '') + '</li>';
      return;
    }
    // 普通文本行归入段落
    LNN_closeList();
    LNN_para.push(LNN_line);
  });
  LNN_flushPara(); LNN_closeList();
  return LNN_html;
}

// AI 气泡统一组装：正文 Markdown + 底部来源标注（📎 来源文件 + 🤖 模型名）
function LNN_wxBuildAiHtml(LNN_answer, LNN_sources, LNN_model) {
  let LNN_html = '<div class="LNN_wx_md">' + LNN_renderMarkdown(LNN_answer) + '</div>';
  const LNN_sourceParts = [];
  if (LNN_sources && LNN_sources.length > 0) LNN_sourceParts.push('📎 来源：' + LNN_sources.join('、'));
  if (LNN_model) LNN_sourceParts.push('🤖 模型：' + LNN_model);
  if (LNN_sourceParts.length > 0) {
    LNN_html += '<span class="LNN_wx_source">' + LNN_wxEscape(LNN_sourceParts.join(' | ')) + '</span>';
  }
  return LNN_html;
}

function LNN_wxAppendBubble(LNN_role, LNN_html) {
  const LNN_row = document.createElement('div');
  LNN_row.className = 'LNN_wx_msg ' + (LNN_role === 'user' ? 'LNN_wx_msg_user' : LNN_role === 'error' ? 'LNN_wx_msg_error' : 'LNN_wx_msg_ai');
  const LNN_bubbleCls = LNN_role === 'error' ? 'LNN_wx_bubble LNN_wx_bubble_error' : LNN_role === 'user' ? 'LNN_wx_bubble LNN_wx_bubble_user' : 'LNN_wx_bubble LNN_wx_bubble_ai';
  LNN_row.innerHTML =
    '<div class="LNN_wx_avatar">' + (LNN_role === 'user' ? '我' : '点') + '</div>' +
    '<div class="' + LNN_bubbleCls + '">' + LNN_html + '</div>';
  LNN_wxChatBox.appendChild(LNN_row);
  LNN_wxChatBox.scrollTop = LNN_wxChatBox.scrollHeight;
  return LNN_row;
}

function LNN_wxAppendLoading() {
  const LNN_row = document.createElement('div');
  LNN_row.className = 'LNN_wx_msg LNN_wx_msg_ai';
  LNN_row.innerHTML =
    '<div class="LNN_wx_avatar LNN_wx_thinking">点</div>' +
    '<div class="LNN_wx_bubble LNN_wx_bubble_ai"><span class="LNN_wx_dots"><i></i><i></i><i></i></span> 点点正在翻看气象知识…</div>';
  LNN_wxChatBox.appendChild(LNN_row);
  LNN_wxChatBox.scrollTop = LNN_wxChatBox.scrollHeight;
  return LNN_row;
}

// 清空聊天区恢复欢迎气泡（切换 / 新建会话时）
function LNN_wxResetChat() {
  LNN_wxChatBox.innerHTML = LNN_WX_WELCOME_HTML;
}

// ---------- 会话管理 ----------

// 拉取会话列表并渲染；LNN_autoSelect=true 时在无选中情况下默认选中最新会话，无会话则自动新建
async function LNN_wxLoadSessions(LNN_autoSelect) {
  try {
    const LNN_resp = await fetch('/api/weather/sessions');
    const LNN_data = await LNN_resp.json();
    console.log('会话列表：', LNN_data);
    if (LNN_data.code !== 0) {
      console.error('加载会话列表失败：', LNN_data.msg);
      return;
    }
    LNN_wxSessions = LNN_data.data.list;
    // 当前选中的会话可能已被其他操作删除
    if (LNN_wxCurrentSessionId && !LNN_wxSessions.some(LNN_s => LNN_s.session_id === LNN_wxCurrentSessionId)) {
      LNN_wxCurrentSessionId = null;
    }
    LNN_wxRenderSessions();
    if (LNN_autoSelect && !LNN_wxCurrentSessionId) {
      if (LNN_wxSessions.length > 0) {
        await LNN_wxSelectSession(LNN_wxSessions[0].session_id);
      } else {
        await LNN_wxCreateSession();
      }
    }
  } catch (LNN_err) {
    console.error('加载会话列表异常：', LNN_err);
  }
}

// 渲染会话条：标题 + 消息数 + 行内重命名 / 删除按钮，当前会话高亮
function LNN_wxRenderSessions() {
  if (!LNN_wxSessions.length) {
    LNN_wxSessionsRow.innerHTML = '<span class="LNN_wx_sessions_empty">暂无会话，点「＋」新建</span>';
    return;
  }
  LNN_wxSessionsRow.innerHTML = LNN_wxSessions.map(LNN_s =>
    '<div class="LNN_wx_session' + (LNN_s.session_id === LNN_wxCurrentSessionId ? ' LNN_wx_session_active' : '') + '" data-id="' + LNN_s.session_id + '">' +
      '<span class="LNN_wx_session_title" title="' + LNN_wxEscape(LNN_s.title) + '">' + LNN_wxEscape(LNN_s.title) + '</span>' +
      '<span class="LNN_wx_session_count">' + LNN_s.message_count + '</span>' +
      '<button type="button" class="LNN_wx_session_btn LNN_wx_session_btn_rename" title="重命名">✎</button>' +
      '<button type="button" class="LNN_wx_session_btn LNN_wx_session_btn_del" title="删除">✕</button>' +
    '</div>'
  ).join('');
}

// 切换会话：清空聊天区 → 加载该会话历史消息渲染为气泡
async function LNN_wxSelectSession(LNN_id) {
  if (LNN_wxSending) {
    window.alert('正在回答中，请先点击「停止」再切换会话');
    return;
  }
  LNN_wxCurrentSessionId = LNN_id;
  LNN_wxRenderSessions();
  LNN_wxResetChat();
  try {
    const LNN_resp = await fetch('/api/weather/sessions/' + LNN_id + '/messages');
    const LNN_data = await LNN_resp.json();
    console.log('历史消息：', LNN_data);
    if (LNN_data.code !== 0) {
      console.error('加载历史消息失败：', LNN_data.msg);
      return;
    }
    LNN_data.data.list.forEach(LNN_m => {
      if (LNN_m.role === 'user') {
        LNN_wxAppendBubble('user', LNN_wxEscape(LNN_m.content));
      } else {
        LNN_wxAppendBubble('ai', LNN_wxBuildAiHtml(LNN_m.content, LNN_m.sources, LNN_m.model));
      }
    });
  } catch (LNN_err) {
    console.error('加载历史消息异常：', LNN_err);
  }
}

// 新建会话：POST 后重拉列表并选中新会话
async function LNN_wxCreateSession() {
  try {
    const LNN_resp = await fetch('/api/weather/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    const LNN_data = await LNN_resp.json();
    console.log('新建会话返回：', LNN_data);
    if (LNN_data.code !== 0) {
      console.error('新建会话失败：', LNN_data.msg);
      return;
    }
    LNN_wxCurrentSessionId = LNN_data.data.session_id;
    LNN_wxResetChat();
    await LNN_wxLoadSessions(false);
    LNN_wxRenderSessions();
  } catch (LNN_err) {
    console.error('新建会话异常：', LNN_err);
  }
}

// 行内重命名：会话 chip 内容替换为 input，Enter/失焦保存，Esc 取消
function LNN_wxStartRename(LNN_chip) {
  const LNN_id = parseInt(LNN_chip.dataset.id, 10);
  const LNN_session = LNN_wxSessions.find(LNN_s => LNN_s.session_id === LNN_id);
  if (!LNN_session) return;
  LNN_chip.innerHTML = '<input class="LNN_wx_session_input" value="' + LNN_wxEscape(LNN_session.title) + '">';
  const LNN_input = LNN_chip.querySelector('input');
  LNN_input.focus();
  LNN_input.select();

  const LNN_commit = async () => {
    const LNN_newTitle = LNN_input.value.trim();
    // 空值 = 取消（Esc 触发），直接还原
    if (!LNN_newTitle || LNN_newTitle === LNN_session.title) {
      LNN_wxRenderSessions();
      return;
    }
    try {
      const LNN_resp = await fetch('/api/weather/sessions/' + LNN_id, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: LNN_newTitle })
      });
      const LNN_data = await LNN_resp.json();
      console.log('重命名会话返回：', LNN_data);
      if (LNN_data.code !== 0) {
        console.error('重命名会话失败：', LNN_data.msg);
        window.alert('重命名失败：' + LNN_data.msg);
      }
    } catch (LNN_err) {
      console.error('重命名会话异常：', LNN_err);
    }
    LNN_wxLoadSessions(false);
  };
  LNN_input.addEventListener('keydown', LNN_e => {
    if (LNN_e.key === 'Enter') { LNN_e.preventDefault(); LNN_input.blur(); }
    if (LNN_e.key === 'Escape') { LNN_input.value = ''; LNN_input.blur(); }
  });
  LNN_input.addEventListener('blur', LNN_commit, { once: true });
}

// 删除会话（confirm 确认）；删除的是当前会话时自动选中最新会话
async function LNN_wxDeleteSession(LNN_id) {
  const LNN_session = LNN_wxSessions.find(LNN_s => LNN_s.session_id === LNN_id);
  const LNN_name = LNN_session ? LNN_session.title : ('会话 ' + LNN_id);
  if (!window.confirm('确定删除会话「' + LNN_name + '」吗？其中的问答记录将一并删除。')) return;
  try {
    const LNN_resp = await fetch('/api/weather/sessions/' + LNN_id, { method: 'DELETE' });
    const LNN_data = await LNN_resp.json();
    console.log('删除会话返回：', LNN_data);
    if (LNN_data.code !== 0) {
      console.error('删除会话失败：', LNN_data.msg);
      window.alert('删除失败：' + LNN_data.msg);
      return;
    }
    if (LNN_id === LNN_wxCurrentSessionId) LNN_wxCurrentSessionId = null;
    await LNN_wxLoadSessions(true);
  } catch (LNN_err) {
    console.error('删除会话异常：', LNN_err);
  }
}

// 会话条事件委托：点击切换 / 重命名 / 删除
LNN_wxSessionsRow.addEventListener('click', LNN_e => {
  const LNN_chip = LNN_e.target.closest('.LNN_wx_session');
  if (!LNN_chip) return;
  const LNN_id = parseInt(LNN_chip.dataset.id, 10);
  if (LNN_e.target.classList.contains('LNN_wx_session_btn_rename')) {
    LNN_wxStartRename(LNN_chip);
    return;
  }
  if (LNN_e.target.classList.contains('LNN_wx_session_btn_del')) {
    LNN_wxDeleteSession(LNN_id);
    return;
  }
  if (LNN_id !== LNN_wxCurrentSessionId) LNN_wxSelectSession(LNN_id);
});

// ＋新建会话
LNN_wxSessionAdd.addEventListener('click', () => {
  if (LNN_wxSending) {
    window.alert('正在回答中，请先点击「停止」再新建会话');
    return;
  }
  LNN_wxCreateSession();
});

// ---------- 发送 / 中断 ----------

// 发送按钮双态：空闲「发送」（蓝绿渐变）→ 发送中红色「停止」
function LNN_wxSetSendBtn(LNN_sending) {
  LNN_wxSendBtn.textContent = LNN_sending ? '停止' : '发送';
  LNN_wxSendBtn.classList.toggle('LNN_wx_send_btn_stop', LNN_sending);
}

async function LNN_wxSendQuestion(LNN_text) {
  if (LNN_wxSending || !LNN_text) return;
  LNN_wxSending = true;
  LNN_wxAborted = false;
  LNN_wxAbortCtrl = new AbortController();
  LNN_wxSetSendBtn(true);
  LNN_wxAppendBubble('user', LNN_wxEscape(LNN_text));
  const LNN_loadingRow = LNN_wxAppendLoading();

  try {
    const LNN_reqBody = { question: LNN_text };
    // 有当前会话时带上 session_id，服务端拼历史上下文并落库
    if (LNN_wxCurrentSessionId) LNN_reqBody.session_id = LNN_wxCurrentSessionId;
    console.log('气象问答发送：', LNN_reqBody);
    const LNN_resp = await fetch('/api/weather/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(LNN_reqBody),
      signal: LNN_wxAbortCtrl.signal
    });
    const LNN_data = await LNN_resp.json();
    console.log('气象问答返回：', LNN_data);

    LNN_loadingRow.remove();
    if (LNN_data.code === 0) {
      LNN_wxAppendBubble('ai', LNN_wxBuildAiHtml(LNN_data.data.answer, LNN_data.data.sources, LNN_data.data.model));
    } else {
      console.error('气象问答失败：', LNN_data.msg);
      LNN_wxAppendBubble('error', LNN_wxEscape(LNN_data.msg));
    }
  } catch (LNN_err) {
    console.error('气象问答异常：', LNN_err);
    LNN_loadingRow.remove();
    if (LNN_wxAborted || LNN_err.name === 'AbortError') {
      // 用户主动中断：显示中断提示气泡
      LNN_wxAppendBubble('ai', '<span class="LNN_wx_interrupted">已中断本次回答</span>');
    } else {
      LNN_wxAppendBubble('error', '网络异常：' + LNN_wxEscape(LNN_err.message));
    }
  } finally {
    LNN_wxSending = false;
    LNN_wxAbortCtrl = null;
    LNN_wxSetSendBtn(false);
    LNN_wxInput.focus();
  }
}

// 输入交互：Enter 发送，Shift+Enter 换行；正在回答时不消费输入
LNN_wxInput.addEventListener('keydown', LNN_e => {
  if (LNN_e.key === 'Enter' && !LNN_e.shiftKey) {
    LNN_e.preventDefault();
    if (LNN_wxSending) return;
    const LNN_text = LNN_wxInput.value.trim();
    if (LNN_text) { LNN_wxInput.value = ''; LNN_wxAutoGrow(); LNN_wxSendQuestion(LNN_text); }
  }
});

// 发送/停止按钮：空闲时发送；发送中点击 = 中止本次请求
LNN_wxSendBtn.addEventListener('click', () => {
  if (LNN_wxSending && LNN_wxAbortCtrl) {
    LNN_wxAborted = true;
    LNN_wxAbortCtrl.abort();
    return;
  }
  const LNN_text = LNN_wxInput.value.trim();
  if (LNN_text) { LNN_wxInput.value = ''; LNN_wxAutoGrow(); LNN_wxSendQuestion(LNN_text); }
});

// 快捷提问（点击即发送）
LNN_wxQuickChips.addEventListener('click', LNN_e => {
  if (LNN_e.target.classList.contains('LNN_wx_chip')) {
    if (LNN_wxSending) return;
    LNN_wxQuickChips.style.display = 'none';
    LNN_wxSendQuestion(LNN_e.target.textContent);
  }
});

// 输入框自适应高度
function LNN_wxAutoGrow() {
  LNN_wxInput.style.height = 'auto';
  LNN_wxInput.style.height = Math.min(LNN_wxInput.scrollHeight, 96) + 'px';
}
LNN_wxInput.addEventListener('input', LNN_wxAutoGrow);

// 初始化：加载知识库文件列表 + 会话列表（默认选中最新，无会话自动新建）
LNN_wxLoadFiles();
LNN_wxLoadSessions(true);
