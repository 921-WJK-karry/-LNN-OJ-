/**
 * 姓名：李南诺 | 学号：24002120324
 * 时间：2026-11-25 | 大模型：GLM-5.3-Flash
 * 说明：准点天气控制器——weather 场景知识库上传 / 列表 / 删除 / RAG 问答
 *       （上传、列表、删除复用 models/LNN_kb.js 的解析入库逻辑，scene 固定 'weather'）
 */

const LNN_fs = require('fs');
const LNN_path = require('path');
const LNN_kbModel = require('../models/LNN_kb');
const LNN_kbCtrl = require('./LNN_kb');
const LNN_wxModel = require('../models/LNN_weather');

// 统一上传错误提示（复用知识库控制器的错误转换）
const LNN_uploadError = LNN_kbCtrl.LNN_uploadError;

// 修复 multipart 文件名编码问题：busboy 默认按 Latin1 解码 UTF-8 文件名
// 还原原理：Latin1 字节序列重编码为 UTF-8 后能精确回退，才认定是乱码并还原
function LNN_fixFilename(LNN_name) {
  if (!LNN_name) return LNN_name;
  const LNN_fixed = Buffer.from(LNN_name, 'latin1').toString('utf8');
  if (LNN_fixed === LNN_name) return LNN_name;
  const LNN_back = Buffer.from(LNN_fixed, 'utf8').toString('latin1');
  return LNN_back === LNN_name ? LNN_fixed : LNN_name;
}

// POST /api/weather/upload —— 上传并解析入库（scene='weather'）
async function LNN_upload(LNN_req, LNN_res) {
  if (!LNN_req.file) {
    return LNN_res.json({ code: 1, msg: '未收到文件', data: null });
  }
  try {
    const LNN_ext = LNN_path.extname(LNN_req.file.originalname).toLowerCase();
    // multer 磁盘存储模式下 file.buffer 为空，需从磁盘读取内容再解析
    const LNN_buf = LNN_fs.readFileSync(LNN_req.file.path);
    const LNN_text = await LNN_kbModel.LNN_extractText(LNN_buf, LNN_ext);
    if (!LNN_text || LNN_text.trim().length < 10) {
      LNN_fs.unlinkSync(LNN_req.file.path);
      return LNN_res.json({ code: 1, msg: '文件解析后未提取到有效文本内容', data: null });
    }

    const LNN_chunks = LNN_kbModel.LNN_splitChunks(LNN_text);
    const LNN_fileId = await LNN_kbModel.LNN_saveFile({
      LNN_filename: LNN_path.basename(LNN_req.file.path),
      LNN_original_name: LNN_fixFilename(LNN_req.file.originalname),
      LNN_file_type: LNN_ext.slice(1),
      LNN_file_size: LNN_req.file.size
    }, LNN_chunks, 'weather');

    console.log('[LNN_wx controller] 文件入库成功（weather 场景）：' + LNN_fixFilename(LNN_req.file.originalname) + '，提取 ' + LNN_text.length + ' 字，分为 ' + LNN_chunks.length + ' 块');
    LNN_res.json({
      code: 0,
      msg: '上传成功',
      data: {
        file_id: LNN_fileId,
        original_name: LNN_fixFilename(LNN_req.file.originalname),
        file_size: LNN_req.file.size,
        text_length: LNN_text.length,
        chunk_count: LNN_chunks.length
      }
    });
  } catch (LNN_err) {
    console.error('[LNN_wx controller] 上传处理失败：', LNN_err.message);
    if (LNN_req.file && LNN_fs.existsSync(LNN_req.file.path)) LNN_fs.unlinkSync(LNN_req.file.path);
    LNN_res.json({ code: 1, msg: LNN_uploadError(LNN_err), data: null });
  }
}

// GET /api/weather/files —— weather 场景文件列表
async function LNN_files(LNN_req, LNN_res) {
  try {
    const LNN_rows = await LNN_kbModel.LNN_listFiles('weather');
    LNN_res.json({
      code: 0,
      msg: '获取成功',
      data: {
        list: LNN_rows.map(LNN_r => ({
          file_id: LNN_r.LNN_file_id,
          original_name: LNN_r.LNN_original_name,
          file_type: LNN_r.LNN_file_type,
          file_size: LNN_r.LNN_file_size,
          chunk_count: LNN_r.LNN_chunk_count,
          created_at: LNN_r.LNN_created_at
        }))
      }
    });
  } catch (LNN_err) {
    console.error('[LNN_wx controller] 获取文件列表失败：', LNN_err.message);
    LNN_res.json({ code: 1, msg: '获取文件列表失败', data: null });
  }
}

// DELETE /api/weather/files/:id —— 删除 weather 场景文件及其文本块（磁盘文件同步删除）
async function LNN_delete(LNN_req, LNN_res) {
  const LNN_fileId = parseInt(LNN_req.params.id, 10);
  if (!LNN_fileId) {
    return LNN_res.json({ code: 1, msg: '文件 ID 不合法', data: null });
  }
  try {
    const LNN_filename = await LNN_kbModel.LNN_deleteFile(LNN_fileId, 'weather');
    if (!LNN_filename) {
      return LNN_res.json({ code: 1, msg: '文件不存在', data: null });
    }
    const LNN_diskPath = LNN_path.join(LNN_kbModel.LNN_UPLOAD_DIR, LNN_filename);
    if (LNN_fs.existsSync(LNN_diskPath)) LNN_fs.unlinkSync(LNN_diskPath);
    console.log('[LNN_wx controller] 已删除文件 ID=' + LNN_fileId + '（' + LNN_filename + '）');
    LNN_res.json({ code: 0, msg: '删除成功', data: null });
  } catch (LNN_err) {
    console.error('[LNN_wx controller] 删除失败：', LNN_err.message);
    LNN_res.json({ code: 1, msg: '删除失败', data: null });
  }
}

// POST /api/weather/ask —— 基于准点天气知识库的 RAG 问答（可选 session_id 开启多轮对话与落库）
async function LNN_ask(LNN_req, LNN_res) {
  const LNN_question = (LNN_req.body.question || '').trim();
  if (!LNN_question) {
    return LNN_res.json({ code: 1, msg: '问题不能为空', data: null });
  }
  if (LNN_question.length > 500) {
    return LNN_res.json({ code: 1, msg: '问题过长（最多 500 字）', data: null });
  }

  // 可选会话：带 session_id 时读取最近 12 条历史拼入上下文，并把本轮问答落库
  const LNN_rawSessionId = LNN_req.body.session_id;
  let LNN_sessionId = null;
  let LNN_history = [];
  try {
    if (LNN_rawSessionId !== undefined && LNN_rawSessionId !== null && LNN_rawSessionId !== '') {
      LNN_sessionId = parseInt(LNN_rawSessionId, 10);
      if (!LNN_sessionId) {
        return LNN_res.json({ code: 1, msg: 'session_id 不合法', data: null });
      }
      const LNN_session = await LNN_wxModel.LNN_getSession(LNN_sessionId);
      if (!LNN_session) {
        return LNN_res.json({ code: 1, msg: '会话不存在', data: null });
      }
      const LNN_historyRows = await LNN_wxModel.LNN_getMessages(LNN_sessionId, 12);
      LNN_history = LNN_historyRows.map(LNN_r => ({ role: LNN_r.LNN_role, content: LNN_r.LNN_content }));
    }
  } catch (LNN_err) {
    console.error('[LNN_wx controller] 读取会话历史失败：', LNN_err.message);
    return LNN_res.json({ code: 1, msg: '读取会话历史失败', data: null });
  }

  try {
    const LNN_r = await LNN_wxModel.LNN_wxAsk(LNN_question, LNN_history);

    // 带会话时：本轮用户问题与 AI 回复落库（回复存 sources 拼接与实际 model）
    if (LNN_sessionId) {
      await LNN_wxModel.LNN_addMessage({ LNN_sessionId, LNN_role: 'user', LNN_content: LNN_question });
      await LNN_wxModel.LNN_addMessage({
        LNN_sessionId,
        LNN_role: 'assistant',
        LNN_content: LNN_r.LNN_reply,
        LNN_sources: LNN_r.LNN_sources.join(','),
        LNN_model: LNN_r.LNN_model
      });
    }

    const LNN_data = {
      answer: LNN_r.LNN_reply,
      sources: LNN_r.LNN_sources,
      provider: LNN_r.LNN_provider,
      model: LNN_r.LNN_model,
      hit_chunks: LNN_r.LNN_hitChunks
    };
    // 带会话时响应增加 session_id；不带时行为不变（向后兼容）
    if (LNN_sessionId) LNN_data.session_id = LNN_sessionId;
    LNN_res.json({ code: 0, msg: '回复成功', data: LNN_data });
  } catch (LNN_err) {
    console.error('[LNN_wx controller] 问答失败：', LNN_err.message);
    LNN_res.json({
      code: 1,
      msg: LNN_err.LNN_hint || '天气助手暂时失灵，请稍后重试',
      data: null
    });
  }
}

// GET /api/weather/sessions —— 会话列表（含消息数、最后消息时间，创建时间倒序）
async function LNN_sessions(LNN_req, LNN_res) {
  try {
    const LNN_rows = await LNN_wxModel.LNN_listSessions();
    LNN_res.json({
      code: 0,
      msg: '获取成功',
      data: {
        list: LNN_rows.map(LNN_r => ({
          session_id: LNN_r.LNN_session_id,
          title: LNN_r.LNN_title,
          message_count: LNN_r.LNN_msg_count,
          last_message_at: LNN_r.LNN_last_at,
          created_at: LNN_r.LNN_created_at
        }))
      }
    });
  } catch (LNN_err) {
    console.error('[LNN_wx controller] 获取会话列表失败：', LNN_err.message);
    LNN_res.json({ code: 1, msg: '获取会话列表失败', data: null });
  }
}

// POST /api/weather/sessions —— 新建会话（title 可选，默认「新会话」）
async function LNN_sessionCreate(LNN_req, LNN_res) {
  let LNN_title = (LNN_req.body.title || '').trim();
  if (!LNN_title) LNN_title = '新会话';
  if (LNN_title.length > 100) {
    return LNN_res.json({ code: 1, msg: '会话标题过长（最多 100 字）', data: null });
  }
  try {
    const LNN_sessionId = await LNN_wxModel.LNN_createSession(LNN_title);
    console.log('[LNN_wx controller] 新建会话 ID=' + LNN_sessionId + '（' + LNN_title + '）');
    LNN_res.json({
      code: 0,
      msg: '创建成功',
      data: { session_id: LNN_sessionId, title: LNN_title, message_count: 0, created_at: new Date().toISOString() }
    });
  } catch (LNN_err) {
    console.error('[LNN_wx controller] 创建会话失败：', LNN_err.message);
    LNN_res.json({ code: 1, msg: '创建会话失败', data: null });
  }
}

// PUT /api/weather/sessions/:id —— 重命名会话
async function LNN_sessionRename(LNN_req, LNN_res) {
  const LNN_sessionId = parseInt(LNN_req.params.id, 10);
  if (!LNN_sessionId) {
    return LNN_res.json({ code: 1, msg: '会话 ID 不合法', data: null });
  }
  const LNN_title = (LNN_req.body.title || '').trim();
  if (!LNN_title) {
    return LNN_res.json({ code: 1, msg: '会话标题不能为空', data: null });
  }
  if (LNN_title.length > 100) {
    return LNN_res.json({ code: 1, msg: '会话标题过长（最多 100 字）', data: null });
  }
  try {
    const LNN_ok = await LNN_wxModel.LNN_renameSession(LNN_sessionId, LNN_title);
    if (!LNN_ok) {
      return LNN_res.json({ code: 1, msg: '会话不存在', data: null });
    }
    LNN_res.json({ code: 0, msg: '重命名成功', data: { session_id: LNN_sessionId, title: LNN_title } });
  } catch (LNN_err) {
    console.error('[LNN_wx controller] 重命名会话失败：', LNN_err.message);
    LNN_res.json({ code: 1, msg: '重命名会话失败', data: null });
  }
}

// DELETE /api/weather/sessions/:id —— 删除会话（消息外键级联删除）
async function LNN_sessionDelete(LNN_req, LNN_res) {
  const LNN_sessionId = parseInt(LNN_req.params.id, 10);
  if (!LNN_sessionId) {
    return LNN_res.json({ code: 1, msg: '会话 ID 不合法', data: null });
  }
  try {
    const LNN_ok = await LNN_wxModel.LNN_deleteSession(LNN_sessionId);
    if (!LNN_ok) {
      return LNN_res.json({ code: 1, msg: '会话不存在', data: null });
    }
    console.log('[LNN_wx controller] 已删除会话 ID=' + LNN_sessionId + '（消息级联删除）');
    LNN_res.json({ code: 0, msg: '删除成功', data: { session_id: LNN_sessionId } });
  } catch (LNN_err) {
    console.error('[LNN_wx controller] 删除会话失败：', LNN_err.message);
    LNN_res.json({ code: 1, msg: '删除会话失败', data: null });
  }
}

// GET /api/weather/sessions/:id/messages —— 会话历史消息（时间正序，含 sources/model）
async function LNN_sessionMessages(LNN_req, LNN_res) {
  const LNN_sessionId = parseInt(LNN_req.params.id, 10);
  if (!LNN_sessionId) {
    return LNN_res.json({ code: 1, msg: '会话 ID 不合法', data: null });
  }
  try {
    const LNN_session = await LNN_wxModel.LNN_getSession(LNN_sessionId);
    if (!LNN_session) {
      return LNN_res.json({ code: 1, msg: '会话不存在', data: null });
    }
    const LNN_rows = await LNN_wxModel.LNN_getMessages(LNN_sessionId);
    LNN_res.json({
      code: 0,
      msg: '获取成功',
      data: {
        session: { session_id: LNN_session.LNN_session_id, title: LNN_session.LNN_title, created_at: LNN_session.LNN_created_at },
        list: LNN_rows.map(LNN_r => ({
          message_id: LNN_r.LNN_message_id,
          role: LNN_r.LNN_role,
          content: LNN_r.LNN_content,
          sources: (LNN_r.LNN_sources || '').split(',').filter(LNN_s => LNN_s !== ''),
          model: LNN_r.LNN_model || '',
          created_at: LNN_r.LNN_created_at
        }))
      }
    });
  } catch (LNN_err) {
    console.error('[LNN_wx controller] 获取历史消息失败：', LNN_err.message);
    LNN_res.json({ code: 1, msg: '获取历史消息失败', data: null });
  }
}

module.exports = {
  LNN_upload, LNN_files, LNN_delete, LNN_ask, LNN_uploadError,
  LNN_sessions, LNN_sessionCreate, LNN_sessionRename, LNN_sessionDelete, LNN_sessionMessages
};
