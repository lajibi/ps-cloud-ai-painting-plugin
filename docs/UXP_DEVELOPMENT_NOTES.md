# Photoshop UXP 开发兼容笔记

本文只记录本项目在 Photoshop 27.2.0、UXP 9.0.2 与 Windows 便携式 Adobe UXP CLI 上实际复现并验证过的问题。以后开发 Photoshop 插件时，先按此清单排查。

## 1. `Plugin Load Successfull` 不代表界面成功启动

UXP CLI 的验证和加载成功只说明 manifest 被宿主接受。JavaScript 入口仍可能在首行依赖初始化时崩溃，表现为菜单里有插件、面板只有黑框。

本项目的真实启动错误是：

```text
ReferenceError: TextEncoder is not defined
```

根因是 `fast-png` 间接依赖的 `iobuffer` 在模块顶层创建 `TextEncoder/TextDecoder`，而 Photoshop 27.2 携带的 UXP 9.0.2 没有这两个浏览器全局对象。

处理原则：

- 在业务 bundle 之前加载独立 `boot.js`，提供完整 UTF-8、latin1 的 `TextEncoder/TextDecoder` 兼容层。
- 不要只在业务入口里补，因为依赖可能在业务入口执行前就已经求值。
- 在最外层捕获启动异常，把错误同时写到面板和 `plugin-data:/ps-cloud-ai-startup-status.txt`。
- 每次构建检查入口顺序，保证 `boot.js` 先于 `index.js`。

## 2. UXP 入口按经典脚本构建

当前环境对普通本地经典脚本最稳定。Vite 默认生成的 `type="module"`、module preload 或内联模块可能让问题难以定位。

本项目的稳定构建形式是：

```html
<script src="./boot.js"></script>
<script src="./index.js"></script>
```

生产校验会拒绝远程脚本、ESM 导出、module preload 和错误的入口顺序。不要为了减少文件数量重新启用 single-file 内联插件，除非在目标 UXP 版本上重新完成真机回归。

## 3. Photoshop 27.2 的画布读取也要进入 `executeAsModal`

最初只把 `putPixels`、建图层等写操作放进 `executeAsModal`。真机点击生成时，`imaging.getSelection/getPixels` 直接报错：

```text
The requested functionality is only allowed from inside a modal scope.
```

因此本项目把整段画布捕获放入只读的模态事务。文件选择器和网络请求仍在模态事务之外，避免长时间占用 Photoshop。

## 4. 选区不要扫描整张大画布

使用 `document.selection.bounds` 先判断是否存在选区，再只对选区边界调用 `imaging.getSelection`。这样可以：

- 避免对 6000px 以上画布逐像素扫描整张蒙版。
- 保留羽化选区的 8 位透明度。
- 正确处理选区的绝对坐标。

选区 bounds 可能超出画布，提交前要和文档边界求交集。`getSelection` 返回的 `sourceBounds` 也要参与坐标换算，不能假设缓冲从 `(0,0)` 开始。

## 5. Imaging API 会裁掉透明区域

`getPixels` 返回的像素区域可能小于请求区域，实际范围在 `result.sourceBounds`。必须把返回数据按偏移补回请求边界，否则透明图层、选区边缘和画布外图层会错位。

已验证场景：

- 全透明图层的 bounds 为 `(0,0)-(0,0)`，使用文档边界构造透明主图。
- 画布外图层 bounds 为 `(-8,-6)-(12,14)`，生成结果能够按负坐标原位写回。
- 当前图层与可见合成都通过 `colorSpace: "RGB"`、sRGB profile、`componentSize: 8` 获取临时数据，源文档保持 RGB/CMYK 和 8/16/32 位不变。

## 6. 所有 Photoshop 图像缓冲都要在 `finally` 中释放

`PhotoshopImageData.dispose()` 不能只放在成功路径。编码、写像素或写蒙版中任一步抛错时也必须释放，否则连续处理大画布会积累原生内存。

本项目对以下对象都使用 `try/finally`：

- `getPixels` 返回的 `imageData`
- `getSelection` 返回的 `imageData`
- `createImageDataFromBuffer` 创建的结果图数据
- 用户蒙版数据

## 6.1 参考图捕获与 UXP 预览必须分离

Photoshop 27.2.0 真机在“参考图管理 → 从当前图层添加”路径连续两次发生原生进程崩溃。Windows 事件记录为同一个 Photoshop.exe 偏移 `0xE51A1B`，异常码分别为 `0xC0000005` 和 `0xC000041D`。这不是可由 JavaScript `catch` 捕获的普通插件异常。

旧路径同时存在两个高危点：

- 直接复用完整画布捕获逻辑，按未裁剪的图层 bounds 分配像素缓冲；图层超出画布或 bounds 过大时，可能申请远高于实际预览所需的原生/JavaScript 内存。
- 把上传用 PNG 的 Base64 Data URL 直接交给 UXP `<img>`。Adobe Imaging API 文档注明，当前 UXP 图像元素应使用 JPEG/Base64。

修复后的固定规则：

1. 当前图层参考图使用独立捕获函数，不再复用生成主图的完整尺寸路径。
2. `boundsNoEffects` 必须先与文档边界求交；没有有效交集时显示可操作错误，不调用 `getPixels`。
3. 原生 `getPixels` 的 `targetSize` 将最长边限制为 2048px；界面不需要也不应读取无限分辨率参考图。
4. 上传资产和显示资产分离：Provider 使用 PNG/JPEG 原始资产，React/UXP `<img>` 只使用独立 JPEG 预览。
5. `getPixels` 返回的 `PhotoshopImageData` 无论编码、取数是否成功，都在 `finally` 中 `dispose()`。
6. 生成结果同样先转换为有限尺寸 JPEG 预览；转换失败时不回退显示原 PNG，只保留“另存”和“导入 PSD”。

## 7. 部分写入用户蒙版前要先 `hideAll`

先创建 `revealAll` 蒙版再向选区 bounds 写入，Photoshop 会保留目标边界之外的白色区域，导致蒙版外仍然可见。真机统计显示错误方案有 7648 个非零蒙版像素，正确方案只有 2452 个。

正确顺序：

1. 新结果层成为活动图层。
2. 创建 `hideAll` 用户蒙版。
3. 用 `putLayerMask` 把原始选区灰度写到其绝对坐标。

失败时删除刚创建的结果层，避免留下空图层。

## 8. GPT Image 2 尺寸必须规范化

不能直接把任意 Photoshop 画布宽高传给 `gpt-image-2`。官方约束包括：

- 每条边必须是 16px 的倍数。
- 最大边不超过 3840px。
- 长短边比例不超过 3:1。
- 总像素在 655,360 到 8,294,400 之间。

本项目会在保持原始比例的前提下搜索最近的合法尺寸。选区实测从 54×46 映射为 976×832。GPT Image 2 自动使用高保真输入，因此不要发送该模型不允许修改的 `input_fidelity`。

OpenAI 编辑接口使用重复的 `image[]` 字段；主图必须排第一，参考图随后。蒙版与主图必须同格式、同尺寸，透明区域表示允许编辑。本项目把 Photoshop 的“选中为不透明”蒙版反转后提交。

## 9. Nano Banana 2 使用 Interactions API

当前官方模型和接口为：

- 模型：`gemini-3.1-flash-image`
- 接口：`POST /v1beta/interactions`
- 图像输入：`{ type: "image", data, mime_type }`
- 输出设置：`response_format` 中的 `aspect_ratio` 与大写 `1K/2K/4K`
- 当前真机返回结果：`interaction.steps[]` 中 `type: "model_output"` 的 `content[]` 图像块

2026-07-16 的真实接口还验证了两个容易被文档示例误导的差异：

- `gemini-3.1-flash-image` 的 `response_format.mime_type` 传 `image/png` 会被拒绝，接口明确要求 `image/jpeg`。
- 成功响应不一定有顶层 `output_image`；解析器必须兼容 `steps[].content[]`，并取最后一个含图像数据的结果。

真实生成耗时 16.4 秒，JPEG 结果成功预览并作为新像素层导入 Photoshop。四张参考图时请求含 5 个图像块：主图加四张参考图。

## 10. Secure Storage 返回值要兼容字节数组

`secureStorage.setItem` 可以接收字符串，但 `getItem` 在当前类型定义中返回 `Uint8Array`。读取时要同时兼容字符串和字节数组。插件重载后测试 Key 能读回；回归结束已清除测试 Key。

## 11. Windows 服务必须运行在 Photoshop 的交互会话

UXP Developer Service 监听 `127.0.0.1:14001`，Photoshop 与服务都应在当前桌面用户会话运行。仅从 SSH 用户启动 CLI，可能拿不到 Photoshop 的 `sessions`，出现：

```text
TypeError: Cannot read properties of undefined (reading 'sessions')
```

如果通过远程桌面开发，UXP 服务必须由 Photoshop 所在的交互用户会话启动。开发版插件的加载状态不会自动跨越 Photoshop 重启；需要在每次宿主重启后使用 UXP Developer Tool 重新加载，或者由开发者自行配置同会话的本地守护任务。

不能仅凭服务端仍显示 Photoshop 已连接就认定开发插件已加载。应检查开发工具的加载成功日志，并确认 Photoshop“插件”菜单中实际出现面板。仓库不包含特定机器的计划任务、用户名、安装目录或远程部署脚本。

## 12. 没有 Inspect GUI 也能获取真实运行时错误

某些缺少完整 `uxp-inspect-frontend` 的 CLI 环境中，`plugin debug` 虽能创建调试 WebSocket，随后仍可能报 `ENOENT`。CLI 退出后旧 WebSocket 令牌不一定继续响应，不能从历史日志复用旧地址。项目中的 `tools/headless-CLICDTInspectMgr.js` 仅用于开发诊断；如需使用，应先备份本机开发工具对应文件，调试结束后立即恢复。优先使用 Adobe 官方 UXP Developer Tool 的 Inspect 功能。

通过本地端口转发连接新建的 Chrome DevTools Protocol 地址，可以读取：

- `Runtime.exceptionThrown`
- 控制台错误
- DOM 是否渲染
- Photoshop API 的真机返回值

这次黑框修复、画布模态错误和完整图层写回验证都通过该通道完成，不应再依赖用户反复截图猜错。

Chrome DevTools Protocol 的 `Runtime.evaluate` 不能盲目依赖默认上下文。先监听 `Runtime.executionContextCreated`，再把得到的 `contextId` 显式传入，否则会报 `Cannot find default execution context`。

## 13. UXP 的 `fetch` 不要显式传 `signal: undefined`

Photoshop 27.2 的 UXP Fetch 在验证 API Key 时实际出现过：

```text
Cannot read properties of undefined (reading 'addEventListener')
```

原因是请求配置对象里存在 `signal` 字段但值为 `undefined`。只有拿到真实 `AbortSignal` 时才把该字段加入请求配置：

```ts
fetch(url, {
  headers,
  ...(signal ? { signal } : {})
});
```

## 14. UXP 9 的交互布局优先使用 Flex

目标环境中 CSS Grid 的自适应交互行发生过高度折叠，表现为按钮、标题和输入框互相遮挡。当前面板统一使用 Flex、明确的最小高度、`min-width: 0` 和可滚动容器，并有测试禁止重新引入 Grid。复杂后代选择器在调试 DOM 时也不稳定，优先给目标元素独立 class，或先取父元素再查询子元素。

## 15. 错误和结果不能只放在长面板正文末尾

固定底部操作栏会让正文末尾的错误提示和生成结果落在当前视口之外，用户感知就是“点击没反应”。当前处理：

- 错误文字同步显示在固定操作栏中，并使用 `aria-live`。
- 生成成功后打开独立结果窗口，明确区分“仅预览”和“已导入 PSD”。
- 预览图片本身不触发写入，必须点击明确的“导入 PSD 新图层”按钮；成功后锁定，防止同一结果重复创建图层。
- 关闭结果窗口后，固定操作栏保留“查看最近成功结果”入口；最近结果使用双槽缓存，Photoshop 或插件重启后仍能恢复。
- 调试时同时检查请求错误、固定状态栏和结果节点，不能只看网络是否返回 200。

## 16. 失效 Provider 要完整下线

外部模型服务停止注册、充值或稳定服务时，不能只隐藏一个按钮。完整下线应同时处理：

1. 删除 Provider 实现与导出。
2. 删除设置、模型选择和说明文字。
3. 从 manifest 网络白名单移除服务域名。
4. 删除对应请求格式与轮询测试。
5. 把用户旧的默认模型迁移到仍受支持的模型。
6. 清理安全存储中遗留的旧密钥。

这样可避免界面仍展示不可用入口、旧网络权限残留，或重载后因持久化的旧模型 ID 导致面板失效。

## 17. 工作台只能有一个受约束的滚动区

UXP 面板不能依赖文档自然滚动，也不能让整个页面滚动后再叠一个固定底栏。稳定结构是：根容器 `height: 100vh; display: flex; flex-direction: column; overflow: hidden`，顶部、模型栏和底部操作栏使用 `flex: 0 0 auto`，只有中间工作区使用 `min-height: 0; flex: 1 1 auto; overflow-y: scroll`。这样操作栏真实占据布局空间，不需要猜高度，鼠标滚轮和拖动滑块也只控制一个明确区域。

0.3.0 在 380×820 真机中验证：中间工作区范围为 `y=125–638`，底部操作栏从 `y=638` 开始；滚动到最大值时最后一个设置区底部正好为 `y=638`，没有覆盖或不可达内容。

## 18. 长任务必须在发起网络请求前给出可见反馈

4K 图像请求可能等待较久。如果只在正文末尾写一行状态，用户会把正常等待理解成按钮失效。当前处理：

- 点击后先同步写入“任务已接收”，再短暂让出一次事件循环，保证 UXP 有机会绘制状态。
- 固定操作栏显示四段进度、模型名称、已等待秒数、4K 慢任务提示和取消按钮。
- 同步任务锁在任何异步步骤前建立，连续双击也只会提交一次；自动重试可在设置中关闭。
- 把最后一次任务状态写入本地设置；插件或 Photoshop 在请求期间退出时，下次启动显示“任务已中断，没有产生结果”，不能伪装成仍在后台生成。
- 调试长任务时可用受控的挂起请求验证进度与取消，不必上传用户画布或消耗真实 API 额度。

## 19. `jpeg-js` 在 UXP 中需要显式 Buffer 兼容层

0.2.0 首次在上传前压缩 Gemini 输入为 JPEG 时，Photoshop UXP 报错：

```text
Buffer is not defined
```

`jpeg-js` 的编码器和解码器在 CommonJS 分支中会直接调用全局 `Buffer`，而 UXP 9 没有这个 Node 全局对象。项目现在显式依赖浏览器版 `buffer` 包，并在 JPEG 编解码前仅在宿主缺失时安装兼容全局。测试必须主动删除测试环境自带的 `Buffer` 再完成 JPEG 往返，不能让 Node 测试环境掩盖 UXP 差异。

## 20. UXP 9 会忽略 `textarea rows` 和无显式高度的文本输入

真机中 `rows={3}` 的额外要求框实际只有 23px 高，同时仍保留 18px 上下内边距，文字因此被裁成一条横线。无显式高度的自定义预设名称输入框也只有 23px。

处理原则：

- 多行输入必须给目标元素独立 class，并同时设置 `height`、`min-height`、`overflow-y: auto`、背景、文字色、`-webkit-text-fill-color` 和行高。
- 完整提示词不能只继承祖先的通用 textarea 规则；动态挂载后要在目标 class 上重复关键尺寸与可读性属性。
- 单行文本输入也要显式设置 `height/min-height`，不能依赖浏览器默认尺寸。
- 当前真机值：额外要求 88px、完整提示词 180px、自定义预设名称 40px、API Key 34px。

## 21. 设置弹窗可以 Portal，核心结果不能再套覆盖层

UXP 9 会把滚动容器末尾的 `position: fixed` 弹窗布局到正文底部。即使 React Portal 已挂到 `body`，固定定位的计算坐标仍可能落在一屏高度之后。稳定方案是：

1. 使用 React Portal 把设置和保存预设弹窗挂到 `document.body`。
2. `body` 本身不滚动，弹窗遮罩使用 `position: absolute; top: 0; left: 0; width: 100vw; height: 100vh`。
3. 内容区单独设置 `overflow-y: scroll`。

生成结果属于核心任务状态，不应作为滚动页面上的第二个覆盖弹窗。0.3.0 改为结果页直接替换工作台：标题、状态和操作栏固定占位，中间预览使用 `min-height: 0; flex: 1 1 auto; overflow: hidden`。380×820 真机中预览区为 `y=102–697`，缓存的 364×364 结果显示在 `y=217–581`，无需滚动或放大面板。

## 22. 不要再用 padding 或实体 spacer 猜固定底栏高度

底部固定操作栏高 175px 时，即使主滚动容器声明 `padding-bottom: 194px`，真机 `scrollHeight` 仍只在最后控件后保留约 10px，导致输入框和预设操作被底栏遮住。

0.2.x 曾使用 194/228px 实体 spacer 规避遮挡，但结果按钮、错误提示和任务进度会动态改变底栏高度，spacer 很快再次失真。0.3.0 已删除固定定位和 spacer，让底栏成为根 flex 布局的正常子项，中间滚动区自动占据剩余高度。

另外，UXP 的宿主样式会给语义化 `footer` 留出约 16px 的默认上边距，即使父容器声明了零间距也会出现空缝。必须在操作栏和结果命令栏上显式写 `margin: 0`；真机复测后滚动区底部与操作栏顶部都为 `y=638`，结果预览底部与命令栏顶部都为 `y=697`。

## 23. Windows 批处理在括号中读取退出码必须启用延迟展开

旧加载脚本在 `if (...)` 块中使用 `%ERRORLEVEL%`，解析时就被提前展开，可能在 reload 失败、load 成功与真正失败之间返回错误结果。修复方式：

- `setlocal EnableExtensions EnableDelayedExpansion`
- 块内统一使用 `!ERRORLEVEL!` 和 `!RESULT!`
- reload 失败后直接按 manifest 执行 load，并把两段日志写进同一个文件。

远程 shell 直接运行加载命令仍可能因不在 Photoshop 的交互会话而报 `sessions`；应回到宿主所在的交互用户会话执行。回退逻辑必须同时记录 reload 和 load 两段结果，并以开发工具的成功日志和 Photoshop 菜单中的实际面板为准。

## 24. “编辑预设提示词”不能冒充自由创作

高级编辑框仍然绑定当前预设的动作、名称和模板语义，用户无法确认请求是否还会混入预设内容。真正的无预设模式必须是独立且可见的产品状态：

- 主流程把净线、平涂、渲染和自由创作放在同一级任务选择中，并持久保存提示模式。
- 自由模式隐藏预设下拉框，自动展开并滚动到 140px 的专用完整提示词输入。
- 空提示词在固定状态栏中阻止提交；不得以空模板或默认提示悄悄替代。
- 生成快照使用名为“自由创作”的临时任务描述，但模型请求中的 prompt 必须与用户输入完全一致。
- 动作、画布来源、选区、参考图和输出档位保持有效；切换模式不能清空两个模式各自的输入。

0.3.0 在 380×820 真机中验证：选择自由创作后预设选择完全消失，140px 自由提示词位于 `y=341–481`；中间滚动区底部和操作栏顶部同为 `y=638`，空提示词状态明确阻止提交。

## 官方依据

- Adobe Imaging API：<https://developer.adobe.com/photoshop/uxp/2022/ps-reference/media/imaging/>
- Adobe Selection API：<https://developer.adobe.com/photoshop/uxp/ps_reference/classes/selection/>
- OpenAI 图像生成指南：<https://developers.openai.com/api/docs/guides/image-generation>
- OpenAI GPT Image 2：<https://developers.openai.com/api/docs/models/gpt-image-2>
- Gemini 图像生成：<https://ai.google.dev/gemini-api/docs/image-generation>
- Gemini 3.1 Flash Image：<https://ai.google.dev/gemini-api/docs/models/gemini-3.1-flash-image>
