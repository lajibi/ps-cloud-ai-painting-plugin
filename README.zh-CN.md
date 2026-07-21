# PS 云 AI 绘画插件

[English](README.md) | 简体中文

一个面向 Photoshop 2026 的开源 UXP 插件，把 AI 线稿清理、基础色和平涂、多风格渲染接入画师熟悉的图层工作流。

> [!IMPORTANT]
> 本项目是独立的实验性开源项目，与 Adobe、OpenAI、Google、Midjourney 以及任何中转服务商均无隶属或背书关系。使用者需要自行提供 API 凭据，并自行承担服务费用、服务条款和上传内容方面的责任。

## 主要功能

- 作为 Photoshop 原生 UXP 面板运行，不修改源图层。
- 支持当前图层、可见画面以及 Photoshop 当前选区。
- 内置 12 个线稿、基础色和风格渲染预设，提示词均可编辑。
- 支持完全不使用预设，直接输入自定义提示词。
- 模型支持时，可从本地文件或 Photoshop 图层添加最多 4 张参考图。
- 生成后先显示结果预览，也可选择生成完成后自动导入。
- 结果以新像素图层导入，并将原选区重新应用为图层蒙版。
- 支持取消、错误分类重试、任务恢复和本地结果缓存。
- API Key 使用 UXP Secure Storage 保存，不写入源码或普通设置文件。

## 支持的模型服务

| 服务 | 默认模型 | 参考图 | 选区蒙版 | 说明 |
| --- | --- | ---: | ---: | --- |
| OpenAI 官方 API | `gpt-image-2` | 最多 4 张 | 支持 | 使用 Images Edit API |
| Google Gemini 官方 API | `gemini-3.1-flash-image` | 最多 4 张 | 支持 | 即 Nano Banana 2；预览 1K，最终最高 4K |
| Aixoras 中转 | 用户可配置 | 暂不支持 | 导入时重用 | 可选第三方服务，可配置兼容的 GPT Image 或 Gemini 模型 |

项目没有实现 Midjourney 自动化。只有在官方或明确授权的 API 可用时，才会考虑加入。

## 环境要求

- Adobe Photoshop 2026 / 27 或更高版本
- 开发加载需要 Adobe UXP Developer Tool
- Node.js 20 或更高版本
- 至少一种可用凭据：
  - 有权访问 `gpt-image-2` 的 OpenAI API Key，或
  - Google AI Studio / Gemini API Key，或
  - 可选的兼容 Aixoras 中转 Key

ChatGPT、Codex 或 Gemini 的个人订阅不是 API 凭据，也不包含本插件的 API 调用额度。

## 快速开始

1. 克隆并构建插件：

   ```bash
   git clone https://github.com/lajibi/ps-cloud-ai-painting-plugin.git
   cd ps-cloud-ai-painting-plugin
   npm ci
   npm run build
   ```

2. 在 Photoshop 中启用开发者模式。
3. 打开 Adobe UXP Developer Tool，选择 **Add Plugin**，定位到 `dist/manifest.json`。
4. 在 UXP Developer Tool 中选中插件，点击 **Load**。
5. 回到 Photoshop，打开 **增效工具（Plugins）→ PS 云 AI 绘画插件**。
6. 打开插件的**设置**，选择服务商，填写并验证 API Key。

使用开发构建时需要保持 UXP Developer Tool 运行。项目生成的 ZIP/CCX 是开发包；要做正式公开分发，仍需遵循 Adobe 的标准打包和签名流程。

## 绘画工作流

1. 打开 Photoshop 文档并选中源图层。
2. 选择“当前图层”或“可见画面”。
3. 如果存在选区，决定是否只处理选区范围。
4. 选择 AI 模型服务。
5. 选择 12 个内置预设之一，或者切换到自定义提示词。
6. 如有需要，打开参考图管理，添加最多 4 张参考图。
7. 检查最终提示词和输出尺寸，然后开始生成。
8. 在结果窗口查看预览，确认后导入为 Photoshop 新图层。

导入图层会按“动作、服务商、预设和时间”命名。生成失败或取消时不会留下空图层。

## 内置预设

| 分类 | 预设 |
| --- | --- |
| 线稿 | 草稿净线、铅笔稿转墨线、彩稿提取线稿 |
| 基础色 | 通用干净平涂、日系动画配色、游戏原画基础配色 |
| 渲染 | 日系赛璐璐、二次元厚涂、国风插画、欧美概念设计、电影写实、3D 角色渲染 |

所有预设的提示词都可以继续编辑，也可以另存为本地自定义预设。

## 隐私与安全

本项目没有自建云端后台。图像数据会从 Photoshop 直接发送到使用者当前选择的模型服务。

UXP 清单中的网络权限仅包括：

- `https://api.openai.com`
- `https://generativelanguage.googleapis.com`
- `https://api.aixoras.com`

API Key 保存在 UXP Secure Storage 中，不会写进本仓库、构建包，也不会由正常应用流程输出到日志。仓库同时排除了环境变量文件、凭据文件、运行时设置、日志、构建结果和安装包。

使用第三方中转前，请自行核对其隐私政策、数据保留规则、价格和模型兼容性。选择 Aixoras 时，源图和提示词会上传到该第三方服务。

如果某个凭据曾经出现在聊天、Issue、截图或日志中，即使它从未进入 Git 仓库，也应该立即撤销并重新生成。

## 开发与验证

```bash
npm ci
npm run check
npm run package:zip
```

常用命令：

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 启动 Vite 开发服务 |
| `npm run typecheck` | 执行 TypeScript 类型检查 |
| `npm test` | 运行单元测试和模拟集成测试 |
| `npm run build` | 构建到 `dist/` |
| `npm run check` | 类型检查、测试、构建和安装包校验 |
| `npm run package:zip` | 生成本地开发用 ZIP/CCX |

自动化测试使用模拟响应，不会调用真实生图接口，也不会消耗 API 额度。

## 项目结构

```text
src/
  core/        生成调度、预设、尺寸映射、错误处理
  photoshop/   图像读取、选区、图层导入和编解码
  providers/   OpenAI、Gemini 和可选 Aixoras 适配器
  storage/     安全凭据、偏好设置、任务与结果缓存
public/        Manifest v5 和 UXP 入口文件
tests/         单元测试和模拟集成测试
tools/         打包、校验和 UXP 开发辅助工具
docs/          可公开的开发记录和回归清单
```

## 当前限制

- 未实现 Midjourney。
- 可选中转目前只接收主图，额外参考图会被禁用。
- 中转模式不会上传选区蒙版，而是在结果导入 Photoshop 时重新应用。
- 基础色结果是一个普通像素图层，不会自动按语义拆分为多个颜色图层。
- 当服务商无法输出画布比例时，极端长宽比可能需要等比覆盖并裁切边缘。
- Photoshop 或 UXP 服务重启后，开发加载的插件需要重新载入。

## 相关文档

- [UXP 开发踩坑记录](docs/UXP_DEVELOPMENT_NOTES.md)
- [Photoshop 真机回归清单](docs/PHOTOSHOP_REGRESSION.md)
- [预设质量验证清单](docs/PRESET_QUALIFICATION.md)
- [Adobe Photoshop UXP Imaging API](https://developer.adobe.com/photoshop/uxp/2022/ps_reference/media/imaging/)
- [OpenAI 图像生成指南](https://developers.openai.com/api/docs/guides/image-generation)
- [Gemini 图像生成指南](https://ai.google.dev/gemini-api/docs/image-generation)

## 贡献与安全报告

欢迎参与改进。提交 Pull Request 前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。安全问题请按 [SECURITY.md](SECURITY.md) 私下报告；公开 Issue 中不要附带真实 API Key 或未授权公开的画稿。

## 许可证

本项目使用 [MIT License](LICENSE) 开源。
