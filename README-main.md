# 四川省执业药师继续教育 · 主脚本 (1.4.1)

适用于 `www.sclpa.cn` 与 `zyys.ihehang.com`，提供课程导航、视频播放控制、文章完成状态检测、本地题库和 AI 答题辅助。支持 ScriptCat（脚本猫）和 Tampermonkey。

> [!TIP]
> ### 📱 手机党专属福利：「易药师」Android 独立 App 现已发布！
> 无需安装浏览器扩展、无需电脑挂机，内置 **全能自动托管 · 本地题库+AI联网答题 · 离线刷题 · 多账号切换 · 后台保活 · 学时PDF导出**。
>
> [![立即下载易药师](https://img.shields.io/badge/🌿_点击前往_易药师官方下载页-v0.1.0_正式版-059669?style=for-the-badge&logo=android&logoColor=white)](https://static.coren.xin/software/yipharm/index.html)
> [![APK直链](https://img.shields.io/badge/⚡_APK_高速直链下载-Android_8.0+-10B981?style=for-the-badge)](https://static.coren.xin/software/update/yipharm/yipharm-v0.1.0.apk)

[![主脚本 近24小时安装](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fscriptcat.org%2Fapi%2Fv2%2Fscripts%2F3660&query=%24.data.today_install&label=%E8%BF%9124%E5%B0%8F%E6%97%B6%E5%AE%89%E8%A3%85&color=brightgreen&style=flat&cacheSeconds=300)](https://scriptcat.org/zh-CN/script-show-page/3660) [![主脚本 总安装](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fscriptcat.org%2Fapi%2Fv2%2Fscripts%2F3660&query=%24.data.total_install&label=%E6%80%BB%E5%AE%89%E8%A3%85&color=brightgreen&style=flat&cacheSeconds=300)](https://scriptcat.org/zh-CN/script-show-page/3660) [![主脚本 脚本猫版本](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fscriptcat.org%2Fapi%2Fv2%2Fscripts%2F3660&query=%24.data.script.version&label=%E8%84%9A%E6%9C%AC%E7%8C%AB%E7%89%88%E6%9C%AC&color=5967bf&style=flat&cacheSeconds=300)](https://scriptcat.org/zh-CN/script-show-page/3660)

[安装主脚本](https://raw.githubusercontent.com/Cooanyh/zhiyeyaoshi/main/zhiyeyaoshi.user.js) · [脚本猫发布页](https://scriptcat.org/zh-CN/script-show-page/3660) · [问题反馈](https://github.com/Cooanyh/zhiyeyaoshi/issues)

课程和考试流程适配 `zyys.ihehang.com`，入口为[四川省执业药师继续教育网站](https://www.sclpa.cn/Default.aspx)。

支持 H5 视频与文章倍速、后台保活、全能托管、多服务商 AI 答题与联网纠错重试。学习进度和考试成绩以平台记录为准。

**如果进入的是 `sc.mtnet.com.cn`，请安装[金航联脚本](https://github.com/Cooanyh/zhiyeyaoshi/blob/main/README-jhl.md)。** 金航联版不支持有效的视频倍速，尚未同步全能托管、错题纠正与答案记忆等功能。两个脚本分别维护版本号，不能用版本数字大小判断功能领先程度。
**请注意高亮平台为本脚本适用** 
<img src="https://scriptcat.org/api/v2/resource/image/ypcGh6vXSUiophed" width="800" />

## 功能

- **课程导航**：提供专业课程、公需课视频、公需课文章及两类考试的快捷入口。
- **视频学习**：默认静音，支持自动播放、多章节切换，以及 1–16 倍速设置（首次默认 6 倍）。
- **H5 倍速控制**：使用标准 HTML5 视频属性，在播放器加载、播放和重新挂载时应用所设倍率；后台暂停时尝试恢复播放。
- **公需课分类遍历**：查找未完成内容，当前分类处理结束后继续切换其他分类。
- **公需文章计时**：按学习倍率加速阅读计时，等待平台确认完成后返回列表继续处理。
- **AI 助手**：支持手动提问，以及考试页面的直连批量答题与自动提交；支持 DeepSeek、OpenAI、Gemini、硅基流动、火山方舟、Anthropic 及自定义 OpenAI 兼容接口，并提供「题库 + AI / 仅 AI / 仅题库」三种答题通道。
- **失败重试与联网纠错**：考试未通过时尝试提取错题并请求 AI 修正，保留已确认答案；重试时可选开启联网检索参考摘要辅助判断；无法读取复核页时携带历轮未及格作答；逐题确认的错答持久化保存在本地题库中用于跨场次排除；连续 3 次请求或解析异常自动跳过当前试卷并继续下一场。
- **后台异常与完成提醒**：视频加载失败、AI 失败或超时、全能托管完成等状态触发桌面通知，同类异常五分钟内不重复提醒；页面通知卡片按状态语义分级着色，测试回执 8 秒后消失；异常页面提醒可点击“我知道了”关闭。
- **运行保活**：服务运行时尝试持有后台任务锁；前台申请屏幕唤醒锁，暂停或离开页面时释放；可选在设置中开启“拦截页面切屏/失焦监听”（默认关闭）。浏览器仍可能冻结、休眠或丢弃页面。
- **全能托管**：按固定顺序处理课程和考试，保存当前阶段，页面刷新或跳转后继续。
- **服务控制**：通过控制面板启停自动化服务，保存播放倍率、重试次数、答题通道和 AI 配置。

## 安装

### 1. 安装脚本管理器

选择一个脚本管理器即可：

- [ScriptCat（脚本猫）](https://scriptcat.org/)：推荐使用。
- [Tampermonkey](https://www.tampermonkey.net/)：也可使用。

### 2. 安装对应脚本

- [GitHub：安装主脚本](https://raw.githubusercontent.com/Cooanyh/zhiyeyaoshi/main/zhiyeyaoshi.user.js)
- [脚本猫：主脚本发布页 #3660](https://scriptcat.org/zh-CN/script-show-page/3660)
- [Greasy Fork：主脚本发布页](https://greasyfork.org/zh-CN/scripts/540285)

点击安装链接，在脚本管理器中确认安装，然后刷新学习页面。若浏览器只显示源码，可将完整代码复制到脚本管理器新建的脚本中并保存。

安装后请确认脚本已启用，避免同时运行多个副本。

## 快速开始

1. 登录继续教育网站，进入对应学习平台。
2. 确认页面右下角出现“执业药师助手”悬浮面板，并检查服务状态。首次使用时，服务默认开启。
3. 在“设置”中调整视频倍速；需要 AI 功能时，选择服务商并填写 API Key，等待自动检测后点击“保存并检测”，设置即时生效。
4. 在“学习”中选择需要处理的课程或考试入口，或开启“全能托管”。
5. 留意课程进度、考试结果及页面提示；需要中止时，点击服务暂停按钮。

### 全能托管

处理顺序为：

```text
专业课视频 → 公需课视频 → 公需课文章 → 专业课考试 → 公需课考试
```

脚本在当前阶段没有待处理内容时进入下一阶段。阶段状态会保存在脚本管理器中；点击原有的课程或考试快捷导航会停止全能托管，切换到所选流程。

“处理完毕”可能包含重试耗尽后跳过的考试，不代表全部考试通过，请以平台记录为准。

## 配置

主脚本的常用配置位于控制面板的“设置”页，无需修改源码。

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| 视频倍速 | 6.0 倍 | 可调范围 1–16 倍，步长 0.5；实际效果受播放器和浏览器影响 |
| 考试失败自动重试次数 | 3 次 | 可设为 0–3 次；0 次跳过错题重试，达到上限后跳过该场并继续其他考试 |
| 答题通道模式 | 题库 + AI | 可选「题库 + AI」「仅 AI」「仅题库」；仅题库模式不调用 AI 接口 |
| AI 服务商与接口地址 | DeepSeek | 内置 DeepSeek、OpenAI、Gemini、硅基流动、火山方舟、Anthropic 及自定义兼容接口 |
| API Key | 未配置 | 输入后自动检测鉴权与模型，点击“保存并检测”应用 |
| 答题模型 | `deepseek-flash` | 检测成功后可在下拉框选择，也支持手动输入自定义模型 ID |
| 错题重试联网检索 | 本地免费联网检索 | 仅在错题复核/重试时触发，可选本地免费检索、DeepSeek 官方联网或关闭 |
| 拦截切屏/失焦监听 | 关闭 | 在“后台与提醒”中按需开启，减少部分播放器在切屏时暂停（刷新生效） |
| 自动化服务 | 开启 | 在“学习”页即时启停，暂停时释放媒体守护和保活资源 |

### AI 配置与数据

已保存的 Key 不会回填到页面输入框；输入新 Key 可替换，保存后清空输入框。密码遮罩不能隔离网站脚本，输入期间仍应只在信任的页面操作。

- 默认服务商为 DeepSeek（`https://api.deepseek.com`），默认模型为 `deepseek-flash`（仅 DeepSeek 官方接口附带关闭思考模式参数）。支持切换 OpenAI、Gemini、硅基流动、火山方舟、Anthropic 或自定义 OpenAI 兼容接口；OpenAI 兼容接口输入 Key 后自动从 `/models` 获取可用文本模型，也可手动填写自定义模型 ID。鉴权与模型列表检测不等同于余额充足。
- API Key、服务商与接口地址、所选模型、答题通道、联网检索开关、播放倍率、重试次数及部分运行状态保存在脚本管理器的本地存储中。未保存的 Key 只用于当前检测，不替换已保存配置。输入框为空且 Key 已配置时，“保存并检测”使用已保存的 Key。
- AI 功能会向配置的接口发送提问内容、题目、选项，以及纠错所需的答题信息；开启错题重试联网检索时，仅将当前错题题干摘要发送至所选检索入口。视频播放功能本身不需要 API Key。
- 不要将真实 API Key 写入源码、提交到仓库或附在反馈截图中。
- 如需更换服务商或模型，请参考[更换 AI 模型教程](https://p.kdocs.cn/s/HNQBR5RAACAEW)。

## 面板与本地题库

- **悬浮面板与防冻结指南**：首次打开会显示后台防冻结设置说明，按指引将学习站点加入浏览器的始终保持活动列表可减少自动冻结；面板支持折叠、拖动记忆位置、脱敏诊断复制，异常提醒卡片按状态语义分级着色且折叠后仍可见。
- **本地题库**：在“设置 → 本地题库”中使用，**自动保存默认关闭**。支持按板块与测试归档、搜索预览、导出离线 ZIP（解压后双击 `index.html` 查看）、导入同格式 JSON/ZIP、跨场次去重以及错答持久化（`wrongAnswers`）；保持逐题确认严格性，总分及格不误将未确认题标为已确认。详见[题库格式说明](https://github.com/Cooanyh/zhiyeyaoshi/blob/main/doc/QUESTION_BANK.md)。

## 常见问题

### 控制面板没有出现

确认当前网站属于脚本匹配范围、脚本管理器及脚本已启用，然后刷新页面。进入金航联平台时，应安装对应的金航联脚本。若仍无面板，请在浏览器控制台查看报错并提交反馈。

### 视频仍然是 1 倍速

主脚本首次使用默认 6 倍速；已保存的倍速设置会保留，可在“设置”中调整。若设置后仍被还原，检查是否同时启用了其他倍速脚本。金航联脚本目前不支持视频倍速。

### 切换到后台后视频停止

脚本会尝试恢复后台播放，并继续处理课程、文章和考试流程；也可在“设置 → 后台与提醒”中开启切屏/失焦监听拦截（刷新生效）。浏览器冻结或休眠标签页时，脚本也会暂停；恢复后继续处理，请观察平台实际记录的进度。

### 文章阅读时长没有加速

在“设置”中调整学习倍速，倍率同时用于视频和公需文章计时。后台阅读计时会维持所设倍率；浏览器冻结或休眠期间不补算阅读时长。文章完成后会等待平台确认保存。

### 考试未通过会怎样

默认最多自动重试 3 次。达到上限、关闭重试或纠错请求失败时，脚本会记录失败场次并尝试继续其他考试，最后提示失败情况。重试次数设为 **0** 表示关闭自动重试，当前实现会跳过失败场次继续处理；平台也可能要求重新学习课程。

AI 答案可能出错，自动纠错不保证通过考试。请核对平台结果，并按平台要求处理未通过的场次。

### API Key 已保存，但 AI 请求失败

确认 Key 有效、账号可使用当前配置的模型、接口地址正确，并查看控制台或 AI 面板的错误提示。反馈时请隐藏 Key 和个人信息。

## 本次更新：1.4.0

- **统一轻量界面与语义通知**：采用轻量生产力风格统一主面板、AI 助手、题库弹窗与引导页视觉（零内联 `style` 属性，完整兼容严格 CSP）；通知卡片按成功/警告/错误/提示分级着色并支持平滑入场，全能托管完成触发桌面通知。
- **多 AI 服务商与答题通道分流**：支持 DeepSeek、OpenAI、Gemini、硅基流动、火山方舟、Anthropic 及自定义 OpenAI 兼容接口，支持自定义 Base URL 与手动模型 ID；新增「题库 + AI / 仅 AI / 仅题库」通道切换。
- **错题重试联网检索**：错题复核或重试纠错时可自动联网检索参考摘要辅助判断（默认本地免费检索，可在设置中切换或关闭）。
- **本地题库与错答持久化**：按标准题干与选项跨场次去重并持久保存 `wrongAnswers`，支持离线 ZIP 导出与同格式 JSON/ZIP 导入，保持逐题确认严格性。
- **AI 直连答题与异常跳过**：考试答题改用直连请求替代面板轮询，连续 3 次接口异常或无效答案自动跳过当前试卷并继续下一场，批末汇总具体跳过原因。
- **答案解析与后台防暂停增强**：兼容 Markdown 符号、单题裸答案、`第N题：答案：...` 及中文标点选项前缀；新增可选的页面切屏/失焦监听拦截开关（默认关闭，刷新生效）；首次默认 6 倍速并支持文章加速计时。

## 问题反馈

通过 [GitHub Issues](https://github.com/Cooanyh/zhiyeyaoshi/issues) 反馈问题，建议附上：

- 使用的脚本名称、版本、浏览器和脚本管理器版本。
- 所在平台、页面类型、复现步骤，以及预期和实际结果。
- 隐藏个人信息后的截图或控制台报错。请勿提供密码、API Key、Cookie 或登录凭据。

## 赞助支持

本脚本永久免费开源、所有功能无任何限制。如果它帮你节省了时间，或者希望支持持续的平台改版适配与维护，欢迎自愿支持：

<div align="center">
<table>
  <tr>
    <td align="center">
      <img src="https://static.coren.xin/donate/wechat.jpg" width="200" alt="微信赞赏码" /><br />
      <b>微信赞赏码（推荐）</b>
    </td>
    <td align="center">
      <img src="https://static.coren.xin/donate/alipay.jpg" width="200" alt="支付宝收款码" /><br />
      <b>支付宝收款码</b>
    </td>
  </tr>
</table>
</div>

- [请作者喝杯咖啡 · 独立赞赏页](https://static.coren.xin/donate/zhiyeyaoshi/index.html)（支持移动端切换与点击放大）
- 也可以通过点个 [GitHub Star](https://github.com/Cooanyh/zhiyeyaoshi) 或在 [ScriptCat 发布页 (#3660)](https://scriptcat.org/zh-CN/script-show-page/3660) 写条好评支持项目。

## 使用边界与许可

本项目用于个人学习和网页自动化研究，与学习平台无隶属关系。使用时请遵守平台规则，核验自动化结果，不用于未授权访问、恶意请求或其他违规用途。

自 1.2.13 起采用 [CC BY-NC-SA 4.0](https://github.com/Cooanyh/zhiyeyaoshi/blob/main/LICENSE)：使用和修改需署名，禁止商业使用，衍生作品须以相同许可分享。更早版本的许可请查看对应历史版本。
