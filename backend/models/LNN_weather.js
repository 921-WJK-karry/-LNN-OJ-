/**
 * 姓名：李南诺 | 学号：24002120324
 * 时间：2026-11-25 | 大模型：GLM-5.3-Flash
 * 说明：准点天气 RAG 模型层——基于「准点天气」知识库（scene=weather）的
 *       检索、提示词拼装与大模型调用（siliconflow 主 / qiniu 备）
 */

const LNN_kbModel = require('./LNN_kb');
const LNN_aiChatModel = require('./LNN_ai_chat');
const LNN_db = require('../config/LNN_db');

// 天气场景系统提示词：角色「点点」，只依据知识库回答
const LNN_WX_PROMPT = '你是准点天气 App 的智能气象助手「点点」。'
  + '\n规则：'
  + '\n1. 只依据下面提供的【知识库检索内容】回答天气知识或准点天气产品相关问题，回答必须能在检索内容中找到依据。'
  + '\n2. 如果检索内容中没有相关信息（例如股票、编程、菜谱等与天气无关的问题），直接回答：「这个问题超出了我的天气知识范围啦～我是准点天气的气象助手点点，您可以问我天气预警、生活指数、准点天气功能等话题，或查看官方帮助中心、联系客服咨询哦」，不得编造。'
  + '\n3. 回答使用中文，语气亲切友好，不超过 150 字。';

// 天气场景 RAG 问答：检索 weather 知识块 Top4 → 拼装提示词（含可选多轮历史）→ 调大模型（主备自动降级）
async function LNN_wxAsk(LNN_question, LNN_history) {
  // 1. 关键词检索 scene='weather' 的知识块 Top4（复用知识库模型检索函数）
  const LNN_chunks = await LNN_kbModel.LNN_searchChunks(LNN_question, 4, 'weather');
  const LNN_context = LNN_chunks.length > 0
    ? LNN_chunks.map((LNN_c, LNN_i) => '【片段' + (LNN_i + 1) + ' · 来源：' + LNN_c.LNN_file_name + '】\n' + LNN_c.LNN_content).join('\n\n')
    : '（未检索到相关内容）';

  // 2. 组装发送给大模型的消息：system 提示词最前 → 历史轮次 → 本轮问题
  const LNN_messages = [{ role: 'system', content: LNN_WX_PROMPT }];
  if (Array.isArray(LNN_history) && LNN_history.length > 0) {
    LNN_history.forEach(LNN_h => LNN_messages.push({ role: LNN_h.role, content: LNN_h.content }));
  }
  LNN_messages.push({ role: 'user', content: '【知识库检索内容】\n' + LNN_context + '\n\n【用户问题】\n' + LNN_question });

  // 3. 控制台输出留证：发送给大模型的数据（含检索片段）
  console.log('\n[LNN_wx RAG] ===== 发送给大模型的数据 =====');
  console.log('检索命中块数：' + LNN_chunks.length);
  LNN_chunks.forEach((LNN_c, LNN_i) => {
    console.log('[LNN_wx RAG] 片段' + (LNN_i + 1) + '（' + LNN_c.LNN_file_name + '，得分 ' + LNN_c.LNN_score + '）：' + LNN_c.LNN_content.slice(0, 80).replace(/\n/g, ' ') + '…');
  });
  console.log(JSON.stringify(LNN_messages, null, 2));

  // 4. 调用大模型：硅基流动优先，异常自动降级七牛
  let LNN_result = null, LNN_usedProvider = 'siliconflow';
  try {
    LNN_result = await LNN_aiChatModel.LNN_chatCompletion(LNN_messages, 'siliconflow');
  } catch (LNN_err) {
    console.warn('[LNN_wx model] 硅基流动失败（' + LNN_err.message + '），自动降级到 qiniu');
    LNN_result = await LNN_aiChatModel.LNN_chatCompletion(LNN_messages, 'qiniu');
    LNN_usedProvider = 'qiniu';
  }

  // 5. 控制台输出留证：大模型返回的数据
  console.log('\n[LNN_wx RAG] ===== 大模型返回的数据 =====');
  console.log(JSON.stringify({ reply: LNN_result.LNN_reply, model: LNN_result.LNN_model, provider: LNN_usedProvider, usage: LNN_result.LNN_usage }, null, 2));

  return {
    LNN_reply: LNN_result.LNN_reply,
    LNN_model: LNN_result.LNN_model,
    LNN_provider: LNN_usedProvider,
    LNN_hitChunks: LNN_chunks.length,
    LNN_sources: [...new Set(LNN_chunks.map(LNN_c => LNN_c.LNN_file_name))]
  };
}

// ========== 会话与消息（多轮对话持久化） ==========

// 会话列表：含每会话消息数与最后消息时间，按创建时间倒序
async function LNN_listSessions() {
  const [LNN_rows] = await LNN_db.query(
    'SELECT s.LNN_session_id, s.LNN_title, s.LNN_created_at, ' +
    'COUNT(m.LNN_message_id) AS LNN_msg_count, MAX(m.LNN_created_at) AS LNN_last_at ' +
    'FROM LNN_wx_sessions s LEFT JOIN LNN_wx_messages m ON m.LNN_session_id = s.LNN_session_id ' +
    'GROUP BY s.LNN_session_id, s.LNN_title, s.LNN_created_at ' +
    'ORDER BY s.LNN_created_at DESC, s.LNN_session_id DESC'
  );
  return LNN_rows;
}

// 新建会话，返回新 session_id
async function LNN_createSession(LNN_title) {
  const [LNN_result] = await LNN_db.query(
    'INSERT INTO LNN_wx_sessions (LNN_title) VALUES (?)', [LNN_title]
  );
  return LNN_result.insertId;
}

// 查询单个会话
async function LNN_getSession(LNN_sessionId) {
  const [LNN_rows] = await LNN_db.query(
    'SELECT LNN_session_id, LNN_title, LNN_created_at FROM LNN_wx_sessions WHERE LNN_session_id = ? LIMIT 1',
    [LNN_sessionId]
  );
  return LNN_rows[0] || null;
}

// 重命名会话，返回是否命中
async function LNN_renameSession(LNN_sessionId, LNN_title) {
  const [LNN_result] = await LNN_db.query(
    'UPDATE LNN_wx_sessions SET LNN_title = ? WHERE LNN_session_id = ?',
    [LNN_title, LNN_sessionId]
  );
  return LNN_result.affectedRows > 0;
}

// 删除会话（消息外键级联删除），返回是否命中
async function LNN_deleteSession(LNN_sessionId) {
  const [LNN_result] = await LNN_db.query(
    'DELETE FROM LNN_wx_sessions WHERE LNN_session_id = ?', [LNN_sessionId]
  );
  return LNN_result.affectedRows > 0;
}

// 查询会话消息：LNN_limit 传数字时取最近 N 条（ask 历史上下文用），不传则全量正序
async function LNN_getMessages(LNN_sessionId, LNN_limit) {
  if (LNN_limit) {
    // 先倒序取最近 N 条，再反转为时间正序
    const [LNN_rows] = await LNN_db.query(
      'SELECT LNN_message_id, LNN_role, LNN_content, LNN_sources, LNN_model, LNN_created_at ' +
      'FROM LNN_wx_messages WHERE LNN_session_id = ? ORDER BY LNN_created_at DESC, LNN_message_id DESC LIMIT ?',
      [LNN_sessionId, LNN_limit]
    );
    return LNN_rows.reverse();
  }
  const [LNN_rows] = await LNN_db.query(
    'SELECT LNN_message_id, LNN_role, LNN_content, LNN_sources, LNN_model, LNN_created_at ' +
    'FROM LNN_wx_messages WHERE LNN_session_id = ? ORDER BY LNN_created_at ASC, LNN_message_id ASC',
    [LNN_sessionId]
  );
  return LNN_rows;
}

// 追加一条消息（user 提问 / assistant 回复落库）
async function LNN_addMessage(LNN_msg) {
  const [LNN_result] = await LNN_db.query(
    'INSERT INTO LNN_wx_messages (LNN_session_id, LNN_role, LNN_content, LNN_sources, LNN_model) VALUES (?, ?, ?, ?, ?)',
    [LNN_msg.LNN_sessionId, LNN_msg.LNN_role, LNN_msg.LNN_content, LNN_msg.LNN_sources || '', LNN_msg.LNN_model || '']
  );
  return LNN_result.insertId;
}

module.exports = {
  LNN_wxAsk, LNN_WX_PROMPT,
  LNN_listSessions, LNN_createSession, LNN_getSession,
  LNN_renameSession, LNN_deleteSession, LNN_getMessages, LNN_addMessage
};
