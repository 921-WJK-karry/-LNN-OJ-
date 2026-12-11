/**
 * 姓名：李南诺 | 学号：24002120324
 * 时间：2026-12-11 | 大模型：GLM-5.3-Flash
 * 说明：AI 旅行规划师控制器——连接状态检测 / 行程方案生成 / 打包清单生成
 */

const LNN_travelModel = require('../models/LNN_travel');

// ==================== GET /api/travel/status：连接状态检测 ====================
async function LNN_status(LNN_req, LNN_res) {
  // .env 未配置 Key：直接返回未配置状态（不发请求）
  if (!LNN_travelModel.LNN_isZhipuConfigured()) {
    console.log('[LNN_travel controller] 状态检测：ZHIPU_API_KEY 未配置');
    return LNN_res.json({
      code: 0,
      msg: '未配置',
      data: { configured: false, connected: false, msg: '未配置：请把密钥写入 backend/.env 的 ZHIPU_API_KEY= 后重启服务' }
    });
  }

  // 已配置：发一次极小测试调用验证连通性（max_tokens 16，内容「你好」）
  const LNN_start = Date.now();
  try {
    await LNN_travelModel.LNN_zhipuChat([{ role: 'user', content: '你好' }], { maxTokens: 16 });
    console.log('[LNN_travel controller] 状态检测：连接成功，耗时 ' + (Date.now() - LNN_start) + 'ms');
    LNN_res.json({
      code: 0,
      msg: '已连接',
      data: { configured: true, connected: true, model: LNN_travelModel.LNN_getZhipuModel(), latency_ms: Date.now() - LNN_start }
    });
  } catch (LNN_err) {
    console.error('[LNN_travel controller] 状态检测：连接失败——', LNN_err.message);
    LNN_res.json({
      code: 0,
      msg: '连接失败',
      data: { configured: true, connected: false, msg: LNN_err.LNN_hint || LNN_err.message }
    });
  }
}

// ==================== POST /api/travel/plan：AI 行程方案生成 ====================

// 组装行程规划 system 提示词
function LNN_buildPlanSystem(LNN_destination, LNN_days, LNN_companion, LNN_preference, LNN_theme) {
  let LNN_sys = '你是一位资深旅行规划师，擅长为中国游客制定可执行、贴合实际的行程方案。'
    + '请根据用户输入生成一份 Markdown 格式的旅行规划，严格遵守以下输出结构：\n'
    + '1. 用「## 第X天」作为分节标题（X 为 1 到 ' + LNN_days + '），每天分为上午、下午、晚上三个时段，用无序列表列出具体安排；\n'
    + '2. 每个时段安排末尾用一句话给出交通衔接建议（如地铁线路、步行时长、打车估算）；\n'
    + '3. 每天行程之后输出「## 预算参考」：按出行人群（' + LNN_companion + '）估算本次 ' + LNN_days + ' 天行程的总花费区间与分项明细（住宿/餐饮/交通/门票娱乐），用表格呈现，总花费用区间表述（如 800-1200 元）；\n'
    + '4. 最后输出「## 实用贴士」：3-5 条针对目的地与偏好的实用建议，用无序列表；\n'
    + '5. 严禁编造具体门票价格与营业数据，一律用区间或「约 xx 元起」表述；推荐地点必须真实存在；\n'
    + '6. 全文使用简体中文，语言精炼可执行，不输出与规划无关的内容。';
  if (LNN_preference) LNN_sys += '\n7. 行程侧重偏好：' + LNN_preference + '。';
  if (LNN_theme) LNN_sys += '\n8. 用户补充的主题需求：' + LNN_theme + '。';
  return LNN_sys;
}

async function LNN_plan(LNN_req, LNN_res) {
  const LNN_destination = (LNN_req.body.destination || '').trim();
  const LNN_days = parseInt(LNN_req.body.days, 10);
  const LNN_companion = (LNN_req.body.companion || '').trim() || '朋友结伴';
  const LNN_preference = (LNN_req.body.preference || '').trim() || '美食寻味';
  const LNN_theme = (LNN_req.body.theme || '').trim();

  // 参数校验
  if (!LNN_destination) {
    return LNN_res.json({ code: 1, msg: '目的地不能为空', data: null });
  }
  if (LNN_destination.length > 30) {
    return LNN_res.json({ code: 1, msg: '目的地过长（最多 30 字）', data: null });
  }
  if (!LNN_days || isNaN(LNN_days) || LNN_days < 1 || LNN_days > 15) {
    return LNN_res.json({ code: 1, msg: '天数须为 1-15 的整数', data: null });
  }
  if (LNN_theme.length > 200) {
    return LNN_res.json({ code: 1, msg: '主题需求过长（最多 200 字）', data: null });
  }

  const LNN_messages = [
    { role: 'system', content: LNN_buildPlanSystem(LNN_destination, LNN_days, LNN_companion, LNN_preference, LNN_theme) },
    { role: 'user', content: '我想去' + LNN_destination + '玩 ' + LNN_days + ' 天，出行人群：' + LNN_companion + '，偏好：' + LNN_preference
      + (LNN_theme ? '，补充需求：' + LNN_theme : '') + '。请生成完整行程方案。' }
  ];

  try {
    const LNN_start = Date.now();
    const LNN_r = await LNN_travelModel.LNN_zhipuChat(LNN_messages, { maxTokens: 3000 });
    const LNN_elapsed = ((Date.now() - LNN_start) / 1000).toFixed(1);
    console.log('[LNN_travel controller] 行程规划成功：' + LNN_destination + ' ' + LNN_days + ' 天，耗时 ' + LNN_elapsed + 's，回复 ' + LNN_r.LNN_reply.length + ' 字');
    LNN_res.json({
      code: 0,
      msg: '生成成功',
      data: { plan: LNN_r.LNN_reply, model: LNN_r.LNN_model, elapsed: LNN_elapsed, usage: LNN_r.LNN_usage || null }
    });
  } catch (LNN_err) {
    console.error('[LNN_travel controller] 行程规划失败：', LNN_err.message);
    LNN_res.json({ code: 1, msg: LNN_err.LNN_hint || '行程规划失败，请稍后重试', data: null });
  }
}

// ==================== POST /api/travel/pack：AI 打包清单生成 ====================

// 组装打包清单 system 提示词：只输出 JSON 数组
function LNN_buildPackSystem(LNN_destination, LNN_days, LNN_season, LNN_travelStyle) {
  return '你是一位旅行装备顾问。请为用户的旅行生成打包清单，要求：\n'
    + '1. 只输出一个 JSON 数组，不要输出任何解释文字，不要用 Markdown 代码块包裹；\n'
    + '2. 数组每项形如 {"category":"证件","item":"身份证","note":"必带"}；\n'
    + '3. 共输出 15-25 项，category 必须从以下 5 个分类中选取：证件、衣物、电子、药品、其他（每类至少 2 项）；\n'
    + '4. note 用 2-6 字简短说明（如 必带/按需/建议/备适量）；\n'
    + '5. 清单要贴合目的地气候与季节、旅行方式与天数，具备真实参考价值。';
}

// 兜底静态打包清单（AI 解析失败 / 未配置时使用，覆盖 5 分类 20 项）
function LNN_fallbackPackList(LNN_destination, LNN_season, LNN_days) {
  const LNN_cold = (LNN_season === '冬季' || LNN_season === '秋季');
  const LNN_hot = (LNN_season === '夏季');
  return [
    { category: '证件', item: '身份证', note: '必带' },
    { category: '证件', item: '手机充电线与充电宝', note: '必带' },
    { category: '证件', item: '学生证/优惠证件', note: '按需' },
    { category: '证件', item: '少量现金与银行卡', note: '建议' },
    { category: '衣物', item: LNN_cold ? '羽绒服/厚外套' : (LNN_hot ? '防晒衣/薄外套' : '长袖外套'), note: '必带' },
    { category: '衣物', item: '换洗衣物（按 ' + LNN_days + ' 天准备）', note: '必带' },
    { category: '衣物', item: '舒适运动鞋', note: '必带' },
    { category: '衣物', item: '雨伞/雨衣', note: '建议' },
    { category: '电子', item: '手机与充电器', note: '必带' },
    { category: '电子', item: '充电宝（≤20000mAh）', note: '必带' },
    { category: '电子', item: '耳机', note: '建议' },
    { category: '电子', item: '插排/多口充电头', note: '按需' },
    { category: '药品', item: '感冒药/肠胃药', note: '建议' },
    { category: '药品', item: '创可贴与消毒棉片', note: '建议' },
    { category: '药品', item: '晕车药', note: '按需' },
    { category: '药品', item: '防晒霜' + (LNN_hot ? '（夏季加强）' : ''), note: '建议' },
    { category: '其他', item: '水杯', note: '建议' },
    { category: '其他', item: '湿巾/纸巾', note: '必带' },
    { category: '其他', item: '垃圾袋与密封袋', note: '建议' },
    { category: '其他', item: '去' + (LNN_destination || '目的地') + '的行程单截图', note: '建议' }
  ];
}

// 解析模型返回的打包清单 JSON：兼容 ```json 包裹，校验字段
function LNN_parsePackItems(LNN_reply) {
  let LNN_text = String(LNN_reply || '').trim();
  // 去掉可能的 Markdown 代码块包裹
  const LNN_fence = LNN_text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (LNN_fence) LNN_text = LNN_fence[1].trim();
  // 截取第一个 [ 到最后一个 ] 之间的内容
  const LNN_start = LNN_text.indexOf('[');
  const LNN_end = LNN_text.lastIndexOf(']');
  if (LNN_start === -1 || LNN_end === -1 || LNN_end <= LNN_start) {
    throw new Error('返回内容中未找到 JSON 数组');
  }
  const LNN_arr = JSON.parse(LNN_text.slice(LNN_start, LNN_end + 1));
  if (!Array.isArray(LNN_arr) || LNN_arr.length === 0) {
    throw new Error('JSON 数组为空');
  }
  const LNN_items = LNN_arr
    .map(LNN_it => ({
      category: typeof LNN_it.category === 'string' ? LNN_it.category.trim() : '',
      item: typeof LNN_it.item === 'string' ? LNN_it.item.trim() : '',
      note: typeof LNN_it.note === 'string' ? LNN_it.note.trim() : ''
    }))
    .filter(LNN_it => LNN_it.category && LNN_it.item)
    .slice(0, 25);
  if (LNN_items.length < 5) {
    throw new Error('有效条目过少（' + LNN_items.length + ' 项）');
  }
  return LNN_items;
}

async function LNN_pack(LNN_req, LNN_res) {
  const LNN_destination = (LNN_req.body.destination || '').trim();
  const LNN_days = parseInt(LNN_req.body.days, 10);
  const LNN_season = (LNN_req.body.season || '').trim() || '春秋';
  const LNN_travelStyle = (LNN_req.body.travelStyle || '').trim() || '背包游';

  // 参数校验
  if (!LNN_destination) {
    return LNN_res.json({ code: 1, msg: '目的地不能为空', data: null });
  }
  if (LNN_destination.length > 30) {
    return LNN_res.json({ code: 1, msg: '目的地过长（最多 30 字）', data: null });
  }
  if (!LNN_days || isNaN(LNN_days) || LNN_days < 1 || LNN_days > 15) {
    return LNN_res.json({ code: 1, msg: '天数须为 1-15 的整数', data: null });
  }

  // 未配置 Key：直接返回兜底清单（保证页面交互可用）
  if (!LNN_travelModel.LNN_isZhipuConfigured()) {
    console.log('[LNN_travel controller] 打包清单：ZHIPU_API_KEY 未配置，返回兜底清单');
    return LNN_res.json({
      code: 0,
      msg: 'AI 未配置，已返回兜底打包清单',
      data: { items: LNN_fallbackPackList(LNN_destination, LNN_season, LNN_days), fallback: true }
    });
  }

  const LNN_messages = [
    { role: 'system', content: LNN_buildPackSystem(LNN_destination, LNN_days, LNN_season, LNN_travelStyle) },
    { role: 'user', content: '目的地：' + LNN_destination + '，行程 ' + LNN_days + ' 天，季节：' + LNN_season + '，旅行方式：' + LNN_travelStyle + '。请生成打包清单 JSON 数组。' }
  ];

  // 首次调用 + 解析失败自动重试 1 次
  for (let LNN_try = 1; LNN_try <= 2; LNN_try++) {
    try {
      const LNN_r = await LNN_travelModel.LNN_zhipuChat(LNN_messages, { maxTokens: 1500 });
      const LNN_items = LNN_parsePackItems(LNN_r.LNN_reply);
      console.log('[LNN_travel controller] 打包清单成功：' + LNN_items.length + ' 项（第 ' + LNN_try + ' 次尝试）');
      return LNN_res.json({
        code: 0,
        msg: '生成成功',
        data: { items: LNN_items, fallback: false }
      });
    } catch (LNN_err) {
      console.error('[LNN_travel controller] 打包清单第 ' + LNN_try + ' 次尝试失败：', LNN_err.message);
      // API Key 类硬错误（未配置/401）不重试，直接返回友好错误
      if (LNN_err.LNN_hint && LNN_err.LNN_hint.indexOf('API Key') !== -1 && LNN_err.LNN_hint.indexOf('无效') !== -1) {
        return LNN_res.json({ code: 1, msg: LNN_err.LNN_hint, data: null });
      }
      if (LNN_try === 1) continue;
      // 两次均失败：返回兜底静态清单
      return LNN_res.json({
        code: 0,
        msg: 'AI 输出解析失败，已返回兜底打包清单',
        data: { items: LNN_fallbackPackList(LNN_destination, LNN_season, LNN_days), fallback: true }
      });
    }
  }
}

module.exports = { LNN_status, LNN_plan, LNN_pack };
