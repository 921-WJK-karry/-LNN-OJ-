/**
 * 姓名：李南诺 | 学号：24002120324
 * 时间：2026-12-11 | 大模型：GLM-5.3-Flash
 * 说明：AI 旅行规划师模型层——智谱 GLM 服务商（BigModel 开放平台，新增服务商，
 *       不影响原有 siliconflow / qiniu 行为）
 */

const LNN_fs = require('fs');
const LNN_path = require('path');

// 读取 .env（服务入口 dotenv 已加载，但直接读取保证独立可用）
function LNN_envGet(LNN_key, LNN_default) {
  const LNN_v = process.env[LNN_key];
  if (LNN_v !== undefined && LNN_v !== '') return LNN_v;
  try {
    const LNN_envFile = LNN_fs.readFileSync(LNN_path.join(__dirname, '..', '.env'), 'utf8');
    const LNN_found = LNN_envFile.split(/\r?\n/).find(LNN_l => LNN_l.match('^\\s*' + LNN_key + '\\s*='));
    if (LNN_found) return LNN_found.split('=')[1].trim();
  } catch (LNN_e) { /* 忽略 */ }
  return LNN_default;
}

// 智谱配置解析：地址 / 模型 / 密钥（默认值与 .env 键一一对应）
function LNN_zhipuConfig() {
  return {
    LNN_apiKey: LNN_envGet('ZHIPU_API_KEY', ''),
    LNN_baseUrl: LNN_envGet('ZHIPU_BASE_URL', 'https://open.bigmodel.cn/api/paas/v4').replace(/\/+$/, ''),
    LNN_model: LNN_envGet('ZHIPU_MODEL', 'glm-4-flash')
  };
}

// 是否已配置 API Key（.env 键存在且非空）
function LNN_isZhipuConfigured() {
  return LNN_zhipuConfig().LNN_apiKey !== '';
}

// 当前生效的模型名
function LNN_getZhipuModel() {
  return LNN_zhipuConfig().LNN_model;
}

// 调用智谱 chat/completions：传入消息数组与可选 { maxTokens }，返回助手回复文本
// 失败时抛出带 LNN_hint（用户可读提示）的错误
async function LNN_zhipuChat(LNN_messages, LNN_opts) {
  const LNN_options = LNN_opts || {};
  const LNN_maxTokens = LNN_options.maxTokens || 2048;
  const LNN_config = LNN_zhipuConfig();

  if (!LNN_config.LNN_apiKey) {
    const LNN_err = new Error('未配置智谱 API Key');
    LNN_err.LNN_hint = 'API Key 未配置：请把密钥写入 backend/.env 的 ZHIPU_API_KEY= 后重启 node app.js';
    throw LNN_err;
  }

  const LNN_payload = {
    model: LNN_config.LNN_model,
    messages: LNN_messages,
    temperature: 0.7,
    max_tokens: LNN_maxTokens
  };

  console.log('[LNN_travel] 发送给大模型的数据：', JSON.stringify(LNN_payload));

  // 90 秒超时保护
  const LNN_controller = new AbortController();
  const LNN_timer = setTimeout(() => LNN_controller.abort(), 90000);

  let LNN_resp;
  try {
    LNN_resp = await fetch(LNN_config.LNN_baseUrl + '/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + LNN_config.LNN_apiKey
      },
      body: JSON.stringify(LNN_payload),
      signal: LNN_controller.signal
    });
  } catch (LNN_err) {
    clearTimeout(LNN_timer);
    const LNN_hint = LNN_err.name === 'AbortError'
      ? 'AI 规划超时（90 秒），请稍后重试或减少天数'
      : '无法连接智谱开放平台，请检查网络';
    const LNN_wrapped = new Error(LNN_err.message);
    LNN_wrapped.LNN_hint = LNN_hint;
    throw LNN_wrapped;
  }

  try {
    const LNN_body = await LNN_resp.json().catch(() => null);

    if (!LNN_resp.ok) {
      const LNN_err = new Error('智谱接口返回 ' + LNN_resp.status);
      LNN_err.LNN_hint = LNN_formatZhipuError(LNN_resp.status, LNN_body);
      console.error('[LNN_travel] 智谱接口错误：', LNN_resp.status, JSON.stringify(LNN_body));
      throw LNN_err;
    }

    const LNN_reply = LNN_body && LNN_body.choices && LNN_body.choices[0]
      && LNN_body.choices[0].message && LNN_body.choices[0].message.content;

    if (!LNN_reply) {
      const LNN_err = new Error('接口响应中没有回复内容');
      LNN_err.LNN_hint = '智谱 AI 未返回有效内容，请稍后重试';
      throw LNN_err;
    }

    console.log('[LNN_travel] 大模型返回的数据：', JSON.stringify(LNN_body));

    return {
      LNN_reply: LNN_reply.trim(),
      LNN_model: LNN_body.model || LNN_config.LNN_model,
      LNN_usage: LNN_body.usage || null
    };
  } finally {
    clearTimeout(LNN_timer);
  }
}

// 将智谱 HTTP 状态码转换为用户可读提示
function LNN_formatZhipuError(LNN_status, LNN_body) {
  if (LNN_status === 401) return 'API Key 无效或未实名认证（401），请到智谱控制台检查';
  if (LNN_status === 429) return '请求过于频繁，触发限流（429），请稍后再试';
  if (LNN_status === 503 || LNN_status === 502) return '智谱服务繁忙，请稍后再试';
  const LNN_msg = LNN_body && (LNN_body.error && LNN_body.error.message || LNN_body.message);
  return '智谱接口调用失败（HTTP ' + LNN_status + (LNN_msg ? '：' + LNN_msg : '') + '）';
}

module.exports = { LNN_zhipuChat, LNN_isZhipuConfigured, LNN_getZhipuModel, LNN_formatZhipuError };
