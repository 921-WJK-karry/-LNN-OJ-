/**
 * 姓名：李南诺 | 学号：24002120324
 * 时间：2026-12-11 | 大模型：GLM-5.3-Flash
 * 说明：AI 旅行规划师路由——连接状态检测 / 行程方案生成 / 打包清单生成
 */

const LNN_express = require('express');
const LNN_router = LNN_express.Router();
const LNN_ctrl = require('../controllers/LNN_travel');

// 连接状态检测（智谱 API Key 是否配置并可用）
LNN_router.get('/status', LNN_ctrl.LNN_status);

// AI 行程方案生成
LNN_router.post('/plan', LNN_ctrl.LNN_plan);

// AI 打包清单生成
LNN_router.post('/pack', LNN_ctrl.LNN_pack);

module.exports = LNN_router;
