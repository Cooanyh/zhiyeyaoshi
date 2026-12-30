// ==UserScript==
// @name         四川省执业药师继续教育
// @namespace    http://tampermonkey.net/
// @version      1.4.1
// @description  四川省执业药师继续教育助手：视频与文章倍速、后台任务、全能托管、多模型 AI 答题与错题联网纠错、错答持久化题库及异常提醒。
// @author       Coren
// @match        https://www.sclpa.cn/*
// @match        https://zyys.ihehang.com/*
// @grant        GM_xmlhttpRequest
// @grant        GM_addStyle
// @grant        unsafeWindow
// @grant        GM_getValue
// @grant        GM_notification
// @grant        GM_setValue
// @connect      api.deepseek.com
// @connect      api.openai.com
// @connect      generativelanguage.googleapis.com
// @connect      api.siliconflow.cn
// @connect      ark.cn-beijing.volces.com
// @connect      api.anthropic.com
// @connect      m.so.com
// @connect      self
// @connect      *
// @inject-into  page
// @run-at       document-start
// @license CC BY-NC-SA 4.0
// license: https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh-hans
// ==/UserScript==

// Script execution starts here. This log should appear first in console if script loads.
console.info('[执业药师] 1.4.1 已加载');

(function() {
    'use strict';

    if (window.__sclpaScriptInstance) return;
    window.__sclpaScriptInstance = { version: '1.4.1' };

    // Prefer constructed sheets: page CSP may reject both <style> and style attributes.
    // The manager API remains the fallback on browsers without constructed stylesheet support.
    function installUiStyle(css) {
        if (typeof CSSStyleSheet === 'function' && 'adoptedStyleSheets' in document &&
            typeof CSSStyleSheet.prototype.replaceSync === 'function') {
            try {
                const sheet = new CSSStyleSheet();
                sheet.replaceSync(css);
                document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
                return;
            } catch (_) { /* Fall back to the script manager's privileged stylesheet API. */ }
        }
        GM_addStyle(css);
    }

    const debugEnabled = GM_getValue('sclpa_debug', false);
    const debugLog = (...args) => { if (debugEnabled) console.debug(...args); };

    const nativeDocAddEventListener = document.addEventListener.bind(document);
    const nativeWinAddEventListener = window.addEventListener.bind(window);
    const blockPageBlurEnabled = GM_getValue('sclpa_block_page_blur', false) === true;
    if (blockPageBlurEnabled) {
        document.addEventListener = function(type, listener, options) {
            if (type === 'visibilitychange' || type === 'webkitvisibilitychange') return;
            return nativeDocAddEventListener(type, listener, options);
        };
        window.addEventListener = function(type, listener, options) {
            if (type === 'blur' || type === 'visibilitychange') return;
            return nativeWinAddEventListener(type, listener, options);
        };
    }

    // ===================================================================================
    // --- 脚本配置 (Script Configuration) ---
    // ===================================================================================

    const AI_PROVIDERS = [
        { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com', defaultModel: 'deepseek-flash', format: 'openai' },
        { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', defaultModel: 'gpt-4o-mini', format: 'openai' },
        { id: 'gemini', label: 'Gemini (OpenAI 兼容)', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', defaultModel: 'gemini-2.5-flash', format: 'openai' },
        { id: 'siliconflow', label: '硅基流动 (SiliconFlow)', baseUrl: 'https://api.siliconflow.cn/v1', defaultModel: 'deepseek-ai/DeepSeek-V3', format: 'openai' },
        { id: 'ark', label: '火山方舟 (豆包)', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', defaultModel: 'doubao-seed-1-6-250615', format: 'openai' },
        { id: 'anthropic', label: 'Anthropic (Claude)', baseUrl: 'https://api.anthropic.com', defaultModel: 'claude-sonnet-4-5', format: 'anthropic' },
        { id: 'custom', label: '自定义 (OpenAI 兼容)', baseUrl: '', defaultModel: '', format: 'openai' }
    ];
    const ANTHROPIC_DEFAULT_MODELS = ['claude-sonnet-4-5', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest'];

    // Get user-defined playback speed from storage, default to 6x if not set
    let currentPlaybackRate = GM_getValue('sclpa_playback_rate', 6.0);
    // Get user-defined AI API Key & provider config from storage
    let aiApiKey = GM_getValue('sclpa_deepseek_api_key', '请在此处填入您自己的 DeepSeek API Key');
    let aiModel = GM_getValue('sclpa_deepseek_model', 'deepseek-flash');
    if (typeof aiModel !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/.test(aiModel)) aiModel = 'deepseek-flash';

    function getAiProviderMeta(id) {
        return AI_PROVIDERS.find(p => p.id === id) || AI_PROVIDERS[0];
    }

    function normalizeAiBaseUrl(raw) {
        let trimmed = String(raw || '').trim().replace(/\/+$/, '');
        if (trimmed.endsWith('/chat/completions')) trimmed = trimmed.slice(0, -'/chat/completions'.length);
        else if (trimmed.endsWith('/v1/messages')) trimmed = trimmed.slice(0, -'/v1/messages'.length);
        return trimmed.replace(/\/+$/, '');
    }

    function resolveAiConfig() {
        const providerId = String(GM_getValue('sclpa_ai_provider', 'deepseek') || 'deepseek');
        const preset = getAiProviderMeta(providerId);
        const savedBase = String(GM_getValue('sclpa_ai_base_url', '') || '').trim();
        const baseUrl = normalizeAiBaseUrl(savedBase || preset.baseUrl);
        const savedKey = String(GM_getValue('sclpa_deepseek_api_key', '') || '').trim();
        const savedModel = String(GM_getValue('sclpa_deepseek_model', '') || '').trim();
        const model = savedModel || preset.defaultModel || 'deepseek-flash';
        const format = String(GM_getValue('sclpa_ai_format', preset.format) || preset.format);
        return { provider: preset.id, label: preset.label, baseUrl, apiKey: savedKey, model, format };
    }

    const CONFIG = {
        VIDEO_PLAYBACK_RATE: currentPlaybackRate,
        AI_API_SETTINGS: {
            API_KEY: aiApiKey,
            DEEPSEEK_API_URL: 'https://api.deepseek.com/chat/completions',
        },
    };

    const DONATE_PAGE_URL = 'https://static.coren.xin/donate/zhiyeyaoshi/index.html';
    const DONATE_WECHAT_QR_URL = 'https://static.coren.xin/donate/wechat.jpg';
    const DONATE_ALIPAY_QR_URL = 'https://static.coren.xin/donate/alipay.jpg';
    const DONATE_COOLDOWN_MS = 3 * 24 * 60 * 60 * 1000;
    const DONATE_KEY_DISMISSED = 'sclpa_donate_dismissed_forever';
    const DONATE_KEY_LAST_SHOWN = 'sclpa_donate_last_shown_at';

    // --- 脚本全局状态 (Global States) ---
    let isServiceActive = GM_getValue('sclpa_service_active', true);
    let scriptMode = GM_getValue('sclpa_script_mode', 'video');
    let isVideoSpeedEngineInitialized = false;
    let refreshVideoSpeedEngine = null;
    let disposeVideoSpeedEngine = null;
    const backgroundPlaybackGuards = new Map();
    let emptyCourseObservation = null;
    let unfinishedTabClicked = false; // Flag to track if "未完成" tab has been clicked in the current page session
    let isPopupBeingHandled = false;
    let isModePanelCreated = false;
    let currentPageHash = '';
    let isChangingChapter = false;
    let isAiStyleInstalled = false;
    let isAiAnswerPending = false; // Flag to track if AI answer is currently being awaited
    let aiBatchGeneration = 0;
    let currentQuestionBatchText = ''; // Renamed from currentQuestionText to reflect batch processing
    let isSubmittingExam = false; // Flag to indicate if exam submission process is ongoing
    // --- 考试自动重试闭环状态 (Exam auto-retry closed loop state) ---
    let examAnswerMemory = loadExamAnswerMemory(); // Map<题目文本, 答案字母>，跨重试轮次保留已确认答案
    let examAttemptCount = 0; // 当前考试链内已自动重试的次数
    let examRetryChainActive = false; // 自首次失败至通过/放弃该场期间为 true
    let isHandlingExamResult = false; // 防止失败弹窗被多处重复处理
    // 上一轮作答的题目与答案组合（Map<题目文本, {answer, options, title}>），
    // 用于没有纠错复核页时把“刚刚的答案组合”回传 AI 修正。
    let lastAttemptData = new Map();
    // 仅保留当前考试重试链；确认错答与未及格轮次分开记录。
    const confirmedWrongAnswers = new Map();
    const failedAttemptAnswers = new Map();
    // 考试批次结束提示相关状态
    let lastStartedExamSignature = ''; // 最近一次“开始考试”所在行的文本，用于记录失败场次与跳过已重试耗尽的场次
    let failedExamSummary = []; // 重试耗尽仍未通过的场次汇总
    let exhaustedExamSignatures = new Set(); // 已重试耗尽的场次签名（跳过，不再自动重进）
    let examSummaryNotified = false; // 防止“全部处理完成”提示重复弹出
    let currentNavContext = GM_getValue('sclpa_nav_context', '');
    // 当前考试所属的考试列表路由，考后用于自动返回并继续下一场考试（专业课优先，公需课其次）。
    let currentExamListRoute = 'https://zyys.ihehang.com/#/onlineExam';
    const runtimeUiState = {
        speedChangeAlertShown: GM_getValue('sclpa_speed_alert_shown', false)
    };
    let publicCourseTraversalTarget = '';
    let publicCourseListActionPending = false;
    const exhaustedPublicCourseCategories = new Set();
    const VIDEO_LOAD_TIMEOUT_MS = 45000;
    const VIDEO_LOAD_MAX_RETRIES = 2;
    const VIDEO_LOAD_FAILURES_KEY = 'sclpa_video_load_failures';
    let videoLoadingState = null;
    let videoLoadFailures = readVideoLoadFailures();
    // 全能托管状态会持久化，页面跳转或刷新后仍能从上一次阶段继续。
    const ALL_IN_ONE_PHASES = [
        { id: 'specialized-video', label: '专业课视频', url: 'https://zyys.ihehang.com/#/specialized', context: 'course' },
        { id: 'public-video', label: '公需课视频', url: 'https://zyys.ihehang.com/#/publicDemand', context: 'course', publicTarget: 'video' },
        { id: 'public-article', label: '公需课文章', url: 'https://zyys.ihehang.com/#/publicDemand', context: 'course', publicTarget: 'article' },
        { id: 'specialized-exam', label: '专业课考试', url: 'https://zyys.ihehang.com/#/onlineExam', context: 'exam' },
        { id: 'public-exam', label: '公需课考试', url: 'https://zyys.ihehang.com/#/openOnlineExam', context: 'exam' }
    ];
    let isAllInOneMode = GM_getValue('sclpa_all_in_one_enabled', false);
    let allInOnePhase = GM_getValue('sclpa_all_in_one_phase', '');
    let allInOneTransitionPending = false;
    const backgroundAlarmMessages = {
        'video-stalled': '视频持续加载无进展，脚本正在尝试恢复。请留意学习进度。',
        'video-skipped': '视频重试后仍无法播放，已暂时跳过；该视频仍未完成，请稍后处理。',
        'video-stopped': '剩余视频加载失败，学习服务已暂停。请返回学习页检查并重试。',
        'ai-failed': 'AI 未返回可用答案，当前试卷保留，请返回学习页处理。',
        'ai-timeout': '等待 AI 答案超时，当前试卷保留，请返回学习页重试。',
        'exam-unknown': '无法确认考试结果，自动跳转已停止，请返回学习页确认。',
        'exam-failed': '存在重试后仍未通过的考试，请返回学习页检查。',
        'scheduler-error': '后台任务执行异常，请返回学习页检查运行状态。',
        'scheduler-fallback': '后台调度不可用，已退回普通计时；后台进度可能变慢，请检查学习页。',
        'page-frozen': '浏览器冻结了后台学习页，学习将暂停；请返回学习页恢复。',
        'all-in-one-done': '全能托管已完成全部阶段，请返回学习页核对平台进度与考试成绩。',
        'test': '这是一条测试通知。点击通知可返回学习页面。'
    };
    const backgroundAlarmTimes = new Map();
    let pendingAutomationNotice = null;
    let automationNoticeTimer = null;
    let backgroundNotificationSequence = 0;
    const backgroundNotificationsPending = new Set();

    const runtimeKeepAwake = createRuntimeKeepAwake();
    const backgroundScheduler = createBackgroundScheduler();
    const scriptSetTimeout = backgroundScheduler.setTimeout;
    const scriptSetInterval = backgroundScheduler.setInterval;
    const scriptClearTimeout = backgroundScheduler.clear;
    const scriptClearInterval = backgroundScheduler.clear;

    const questionBank = createQuestionBank();

    function createQuestionBank(){
        const KEY='sclpa_question_bank_v1', ENABLED='sclpa_question_bank_record', INTRO='sclpa_question_bank_intro_v1';
        const FORMAT='sclpa-question-bank', MAX_RECORDS=5000, MAX_JSON=8*1024*1024, MAX_ZIP=32*1024*1024, PAGE=40;
        let state=null, index=null, positions=null, stateBytes=0, context=null, dirty=false, flushTimer=null, modal=null, previousFocus=null, locked=false, warned=false;
        const text=value=>String(value??'').normalize('NFKC').replace(/\s+/g,' ').trim();
        const title=value=>text(value).replace(/^\d+\s*[、.．:：)）]\s*/, '');
        const enabled=()=>GM_getValue(ENABLED,false)===true;
        const empty=()=>({schema:FORMAT,version:1,questions:[]});
        const encode=value=>new TextEncoder().encode(value);
        const key=q=>JSON.stringify([title(q.title),q.options.map(o=>text(o.text)).sort()]);
        const group=q=>JSON.stringify([q.section,q.exam]);
        const id=q=>key(q);
        const combination=q=>JSON.stringify(q.answer.map(label=>text(q.options.find(o=>o.label===label)?.text)).sort());
        function normalizeWrongAnswers(rawWrong, options){
            if(!Array.isArray(rawWrong))return [];
            const valid=new Set(options.map(o=>o.label));
            const out=[];
            rawWrong.forEach(w=>{
                const letters=Array.from(new Set(String(w??'').toUpperCase().replace(/[^A-Z]/g,'').split('').filter(l=>valid.has(l)))).sort().join('');
                if(letters&&!out.includes(letters))out.push(letters);
            });
            return out;
        }
        function normalizeQuestion(raw, imported=false){
            if(!raw || typeof raw!=='object' || Array.isArray(raw))throw Error('题目必须是对象');
            if(typeof raw.title!=='string' || !title(raw.title) || raw.title.length>4000)throw Error('题干为空或超过4000字符');
            if(!Array.isArray(raw.options)||raw.options.length<2||raw.options.length>26)throw Error('每题须有2–26个选项');
            const options=raw.options.map((option,i)=>{
                const match=typeof option==='string'?option.match(/^\s*([A-Z])[.．、:：)）]\s*([\s\S]*)$/i):null;
                const label=String(match?match[1]:option?.label??'').toUpperCase();
                const content=match?match[2]:option?.text;
                if(!/^[A-Z]$/.test(label)||typeof content!=='string'||!text(content)||content.length>4000)throw Error('选项标签或内容无效');
                return {label,text:text(content)};
            });
            if(new Set(options.map(o=>o.label)).size!==options.length)throw Error('选项标签重复');
            const status=raw.status??'unresolved';
            if(!['confirmed','unresolved','conflict'].includes(status))throw Error('答案状态无效');
            const type=['single','multiple','unknown'].includes(raw.type)?raw.type:'unknown';
            if(!Array.isArray(raw.answer??[]))throw Error('answer须为选项字母数组');
            const answer=Array.from(new Set((raw.answer??[]).map(a=>String(a).toUpperCase()))).sort();
            if(answer.some(a=>!/^[A-Z]$/.test(a)||!options.some(o=>o.label===a)) || (type==='single'&&answer.length>1))throw Error('答案包含无效选项');
            if(status==='confirmed'&&!answer.length)throw Error('已确认答案不能为空');
            const section=raw.section??'导入题库', exam=raw.exam??'未命名测试';
            if(typeof section!=='string'||typeof exam!=='string'||section.length>200||exam.length>200)throw Error('板块或测试名称无效');
            const wrongAnswers=status==='confirmed'?[]:normalizeWrongAnswers(raw.wrongAnswers,options);
            return {section:text(section)||'导入题库',exam:text(exam)||'未命名测试',title:title(raw.title),type,options,
                answer:status==='confirmed'?answer:[],wrongAnswers,status,source:imported?'import':raw.source==='platform'?'platform':'import'};
        }
        function dedupeQuestions(list){
            const map=new Map();
            list.forEach(item=>{
                const k=key(item);
                const old=map.get(k);
                if(!old){map.set(k,item);return;}
                if(old.status!=='confirmed'&&item.status==='confirmed'){map.set(k,{...item,wrongAnswers:[]});return;}
                if(old.status!=='confirmed'&&item.status!=='confirmed'&&Array.isArray(item.wrongAnswers)){
                    const merged=new Set(old.wrongAnswers||[]);
                    item.wrongAnswers.forEach(w=>merged.add(w));
                    old.wrongAnswers=[...merged];
                }
            });
            return [...map.values()];
        }
        function validate(payload, imported=false){
            if(!payload || payload.schema!==FORMAT || payload.version!==1 || !Array.isArray(payload.questions))throw Error('不是受支持的题库格式（schema/version/questions）');
            if(payload.questions.length>MAX_RECORDS)throw Error('单个题库最多5000题');
            return {schema:FORMAT,version:1,questions:dedupeQuestions(payload.questions.map(q=>normalizeQuestion(q,imported)))};
        }
        function load(){
            if(state)return state;
            const raw=GM_getValue(KEY,'');
            try{
                if(raw && (typeof raw!=='string'||raw.length>MAX_JSON))throw Error('本地题库超出范围');
                state=raw?validate(JSON.parse(raw)):empty();stateBytes=encode(JSON.stringify(state)).length;if(stateBytes>MAX_JSON)throw Error('本地题库过大');
            }catch(_){state=empty();locked=true;report('本地题库无法读取，已保留原数据，停止写入。请先检查脚本管理器中的题库备份。');}
            return state;
        }
        function report(message){
            const node=document.getElementById('sqb-status');if(node)node.textContent=message;
            if(!warned){warned=true;showAutomationNotice(message);}
        }
        function serialize(next){const raw=JSON.stringify(next);if(encode(raw).length>MAX_JSON)throw Error('题库超过8 MiB，请先导出备份');return raw;}
        function save(next){
            if(locked)throw Error('本地题库无法读取，未覆盖原数据');
            const raw=serialize(next);
            const result=GM_setValue(KEY,raw);
            if(result?.catch)result.catch(()=>report('题库写入失败，请导出当前题库备份。'));
        }
        function flush(){
            if(flushTimer!==null){scriptClearTimeout(flushTimer);flushTimer=null;}
            if(!dirty)return;
            try{save(load());dirty=false;index=null;}catch(error){report(error.message);}
        }
        function changed(){index=null;dirty=true;if(flushTimer===null)flushTimer=scriptSetTimeout(flush,500);}
        function domQuestion(item){
            return {title:getNormalizedQuestionTitle(item),type:/多选/.test(item.querySelector('.examination-body-title')?.innerText||'')?'multiple':/单选/.test(item.querySelector('.examination-body-title')?.innerText||'')?'single':'unknown',
                options:Array.from(item.querySelectorAll('.examination-check-item')).map(o=>o.innerText.trim())};
        }
        function start(button){
            const row=button?.closest('tr')||button?.closest('.el-card')||button?.closest('li');
            const names=row?Array.from(row.querySelectorAll('[data-exam-name], .exam-name, .course-name, td .cell')).map(n=>n.innerText.trim()):[];
            const exam=names.find(n=>n&&!/^\d+$|^开始考试$|^待考试$|^未完成$|^已完成$/.test(n))||'';
            context={section:currentExamListRoute.toLowerCase().includes('openonlineexam')?'公需课考试':'专业课考试',exam:cleanName(exam)||'未命名测试'};
            if(enabled())GM_setValue('sclpa_question_bank_context',context);
        }
        function cleanName(value){return text(value).replace(/\b\d{17}[\dXx]\b/g,'').slice(0,160);}
        function getContext(){
            const explicit=document.querySelector('[data-exam-title], .examination-title, .exam-title');
            if(context&&!cleanName(explicit?.innerText))return context;
            const stored=GM_getValue('sclpa_question_bank_context',null);
            context={section:context?.section||(stored?.section==='公需课考试'?'公需课考试':'专业课考试'),exam:cleanName(explicit?.innerText||stored?.exam)||'未命名测试'};
            return context;
        }
        function merge(target, candidate){
            const existing=target.get(id(candidate));
            if(!existing){target.set(id(candidate),candidate);return;}
            if(candidate.status==='unresolved')return;
            if(existing.status==='confirmed'&&existing.source==='platform'&&candidate.source==='import')return;
            if(candidate.status==='confirmed'&&candidate.source==='platform'){
                const previousTexts=new Set(candidate.answer.map(l=>text(candidate.options.find(o=>o.label===l).text)));
                existing.answer=existing.options.filter(o=>previousTexts.has(text(o.text))).map(o=>o.label).sort();
                existing.wrongAnswers=[];
                existing.status='confirmed';existing.source='platform';if(candidate.type!=='unknown')existing.type=candidate.type;else if(existing.answer.length>1)existing.type='multiple';return;
            }
            if(existing.status==='unresolved'){
                const labels=new Set(candidate.answer.map(l=>text(candidate.options.find(o=>o.label===l).text)));
                existing.answer=existing.options.filter(o=>labels.has(text(o.text))).map(o=>o.label).sort();existing.wrongAnswers=[];existing.status=candidate.status;existing.source=candidate.source;if(candidate.type!=='unknown')existing.type=candidate.type;else if(existing.answer.length>1)existing.type='multiple';return;
            }
            if(existing.status==='conflict'||candidate.status==='conflict'||combination(existing)!==combination(candidate)){
                existing.answer=[];existing.status='conflict';
            }
        }
        function record(question, answer=''){
            if(!enabled())return;
            try{
                const q=normalizeQuestion({...getContext(),...question,source:'platform',status:answer?'confirmed':'unresolved',answer:answer?[...canonicalAnswer(answer)]:[]});
                const current=load();if(locked)return;
                if(!positions)positions=new Map(current.questions.map((old,i)=>[id(old),i]));
                const position=positions.get(id(q));
                let replacement=q,delta=encode(JSON.stringify(q)).length+1;
                if(position!==undefined){const old=current.questions[position];if(!answer)return;replacement={...old,answer:[...old.answer]};const map=new Map([[id(old),replacement]]);merge(map,q);delta=encode(JSON.stringify(replacement)).length-encode(JSON.stringify(old)).length;}
                if(stateBytes+delta>MAX_JSON){report('题库已达8 MiB上限，请先导出备份。');return;}
                if(position===undefined){if(current.questions.length>=MAX_RECORDS){report('题库已达5000题上限，请先导出备份。');return;}positions.set(id(q),current.questions.length);current.questions.push(q);}else current.questions[position]=replacement;
                stateBytes+=delta;changed();
            }catch(_){report('部分题目结构无法识别，未存为正确答案。');}
        }
        function attempt(item){record(domQuestion(item));}
        function wrong(question, answer){
            let q;try{q=normalizeQuestion({...question,answer:[],status:'unresolved'});}catch(_){return;}
            const letters=canonicalAnswer(answer);const labels=letters.split('');
            if(!labels.length||labels.some(l=>!q.options.some(o=>o.label===l)))return;
            q.answer=labels;const rejected=combination(q);let touched=false;
            const current=load();if(locked)return;
            if(!positions)positions=new Map(current.questions.map((old,i)=>[id(old),i]));
            let pos=positions.get(id(q));
            if(pos===undefined){
                if(current.questions.length>=MAX_RECORDS)return;
                const entry=normalizeQuestion({...getContext(),...question,answer:[],wrongAnswers:[letters],status:'unresolved'});
                positions.set(id(entry),current.questions.length);
                current.questions.push(entry);
                stateBytes+=encode(JSON.stringify(entry)).length+1;
                changed();
                return;
            }
            const old=current.questions[pos];
            if(old.status==='confirmed'&&combination(old)===rejected){old.answer=[];old.status='unresolved';touched=true;}
            if(old.status!=='confirmed'){
                const wrongTexts=new Set(labels.map(l=>text(q.options.find(o=>o.label===l).text)));
                const mapped=old.options.filter(o=>wrongTexts.has(text(o.text))).map(o=>o.label).sort().join('');
                if(mapped){
                    const list=Array.isArray(old.wrongAnswers)?old.wrongAnswers:[];
                    if(!list.includes(mapped)){list.push(mapped);old.wrongAnswers=list;touched=true;}
                }
            }
            if(touched){stateBytes=encode(JSON.stringify(current)).length;changed();}
        }
        function getWrongAnswers(question){
            let q;try{q=normalizeQuestion({...question,answer:[],status:'unresolved'});}catch(_){return [];}
            const current=load();
            if(!positions)positions=new Map(current.questions.map((old,i)=>[id(old),i]));
            const pos=positions.get(id(q));
            if(pos===undefined)return [];
            const row=current.questions[pos];
            if(!row||row.status==='confirmed'||!Array.isArray(row.wrongAnswers))return [];
            return row.wrongAnswers.map(w=>{
                const texts=new Set(String(w).split('').map(l=>text(row.options.find(o=>o.label===l)?.text)).filter(Boolean));
                return q.options.filter(o=>texts.has(text(o.text))).map(o=>o.label).sort().join('');
            }).filter(Boolean);
        }
        function confirmEntries(entries){
            if(!enabled()||!Array.isArray(entries)||!entries.length)return;
            entries.forEach(entry=>{
                if(!entry||!entry.title||!entry.answer||!Array.isArray(entry.options)||!entry.options.length)return;
                record({title:entry.title,options:entry.options,type:entry.type||'unknown'},entry.answer);
            });
            flush();
        }
        function review(){
            if(!enabled()&&!GM_getValue(KEY,''))return;
            document.querySelectorAll('.examination-body-item').forEach(item=>{
                const stateNode=item.querySelector('.details-state');
                const details=item.querySelector('.examination-details');
                if(!stateNode || !isElementVisible(stateNode))return;
                const q=domQuestion(item), stateText=stateNode.innerText.trim();
                const isWrong=/回答错误|作答错误/.test(stateText)||stateNode.classList.contains('danger');
                const isCorrect=!isWrong&&(/回答正确|作答正确|正确/.test(stateText)||stateText.length>0);
                let previous=item.querySelector('.examination-details em')?.innerText.trim()||'';
                if(!previous){
                    const checkedLetters=Array.from(item.querySelectorAll('.examination-check-item')).filter(opt=>
                        opt.classList.contains('is-checked')||opt.classList.contains('checked')||opt.classList.contains('active')||Boolean(opt.querySelector('input:checked'))
                    ).map(opt=>opt.innerText.trim().match(/^([A-Za-z])[.．、:：)）]/)?.[1]).filter(Boolean);
                    if(checkedLetters.length)previous=checkedLetters.join('');
                }
                if(!previous)previous=lastAttemptData.get(q.title)?.answer||'';
                if(isWrong&&previous){wrong(q,previous);}
                const explicit=(details?.innerText||'').match(/(?:正确答案|参考答案)\s*[:：]\s*([A-Z](?:[\s、,，]*[A-Z])*)/i)?.[1];
                const correct=isCorrect?previous:'';
                if(explicit||correct)record(q,explicit||correct);
            });flush();
        }
        function lookup(question,withSource=false){
            let q;try{q=normalizeQuestion({...question,answer:[],status:'unresolved'});}catch(_){return '';}
            if(new Set(q.options.map(o=>text(o.text))).size!==q.options.length)return '';
            if(!index){index=new Map();load().questions.forEach(row=>{const k=key(row);if(!index.has(k))index.set(k,[]);index.get(k).push(row);});}
            const candidates=index.get(key(q))||[];
            const platform=candidates.filter(r=>r.source==='platform'&&r.status!=='unresolved');
            const usable=platform.length?platform:candidates.filter(r=>r.status!=='unresolved');
            if(!usable.length||usable.some(r=>r.status!=='confirmed'))return '';
            const combos=new Set(usable.map(combination));if(combos.size!==1)return '';
            const resultTexts=new Set(usable[0].answer.map(l=>text(usable[0].options.find(o=>o.label===l).text)));
            const result=q.options.filter(o=>resultTexts.has(text(o.text))).map(o=>o.label).sort().join('');
            if(!result || (q.type==='single'&&result.length!==1) || isConfirmedWrongAnswer({title:q.title,options:q.options.map(o=>o.label+'.'+o.text)},result))return '';
            return withSource?{answer:result,source:platform.length?'platform':'import'}:result;
        }
        function lookupItem(item,withSource=false){return lookup(domQuestion(item),withSource);}
        function importPayload(payload){
            const incoming=validate(payload,true), current=load();if(locked)throw Error('本地题库无法读取，未覆盖原数据');
            const next=validate(JSON.parse(JSON.stringify(current)));
            const map=new Map(next.questions.map(q=>[id(q),q]));incoming.questions.forEach(q=>merge(map,q));
            next.questions=[...map.values()];if(next.questions.length>MAX_RECORDS)throw Error('合并后超过5000题，未导入');
            save(next);state=next;stateBytes=encode(JSON.stringify(next)).length;index=null;positions=null;dirty=false;if(flushTimer!==null){scriptClearTimeout(flushTimer);flushTimer=null;}
            return {imported:incoming.questions.length,total:next.questions.length,conflicts:next.questions.filter(q=>q.status==='conflict').length};
        }
        let crcTable=null;
        function crc32(bytes){
            if(!crcTable)crcTable=Uint32Array.from({length:256},(_,n)=>{for(let k=0;k<8;k++)n=(n&1)?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
            let crc=0xffffffff;for(const byte of bytes)crc=crcTable[(crc^byte)&255]^(crc>>>8);return (crc^0xffffffff)>>>0;
        }
        function zip(entries){
            const parts=[],directory=[];let offset=0,centralSize=0;
            for(const [name,content] of entries){
                const filename=encode(name), bytes=encode(content), crc=crc32(bytes), header=new Uint8Array(30+filename.length), view=new DataView(header.buffer);
                view.setUint32(0,0x04034b50,true);view.setUint16(4,20,true);view.setUint16(6,0x800,true);view.setUint16(12,0x21,true);
                view.setUint32(14,crc,true);view.setUint32(18,bytes.length,true);view.setUint32(22,bytes.length,true);view.setUint16(26,filename.length,true);header.set(filename,30);
                const central=new Uint8Array(46+filename.length), cv=new DataView(central.buffer);
                cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint16(8,0x800,true);cv.setUint16(14,0x21,true);
                cv.setUint32(16,crc,true);cv.setUint32(20,bytes.length,true);cv.setUint32(24,bytes.length,true);cv.setUint16(28,filename.length,true);cv.setUint32(42,offset,true);central.set(filename,46);
                parts.push(header,bytes);directory.push(central);offset+=header.length+bytes.length;centralSize+=central.length;
                if(offset+centralSize+22>MAX_ZIP)throw Error('导出超过32 MiB，请缩小题库后重试');
            }
            const end=new Uint8Array(22),ev=new DataView(end.buffer);ev.setUint32(0,0x06054b50,true);ev.setUint16(8,entries.length,true);ev.setUint16(10,entries.length,true);ev.setUint32(12,centralSize,true);ev.setUint32(16,offset,true);
            return new Blob([...parts,...directory,end],{type:'application/zip'});
        }
        async function readZip(bytes){
            if(bytes.length>MAX_ZIP||bytes.length<22)throw Error('ZIP过大或不完整');
            const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let end=-1;
            for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--){if(view.getUint32(i,true)===0x06054b50&&i+22+view.getUint16(i+20,true)===bytes.length){end=i;break;}}
            if(end<0)throw Error('ZIP目录不完整');
            const count=view.getUint16(end+10,true), central=view.getUint32(end+16,true), size=view.getUint32(end+12,true);
            if(view.getUint16(end+4,true)||view.getUint16(end+6,true)||count!==view.getUint16(end+8,true)||count>6000||central+size!==end)throw Error('不支持此ZIP结构');
            const decoder=new TextDecoder('utf-8',{fatal:true});let cursor=central,found=null;
            for(let n=0;n<count;n++){
                if(cursor+46>end||view.getUint32(cursor,true)!==0x02014b50)throw Error('ZIP条目无效');
                const flags=view.getUint16(cursor+8,true), method=view.getUint16(cursor+10,true), crc=view.getUint32(cursor+16,true), packed=view.getUint32(cursor+20,true), length=view.getUint32(cursor+24,true);
                const nameLength=view.getUint16(cursor+28,true), extra=view.getUint16(cursor+30,true), comment=view.getUint16(cursor+32,true), local=view.getUint32(cursor+42,true);
                const next=cursor+46+nameLength+extra+comment;if(next>end)throw Error('ZIP条目越界');
                const name=decoder.decode(bytes.subarray(cursor+46,cursor+46+nameLength));
                if(/(^[/\\]|^[A-Za-z]:|[\x00-\x1f]|(?:^|[/\\])\.\.(?:[/\\]|$))/.test(name))throw Error('ZIP包含不安全路径');
                if(name.split('/').at(-1)==='question-bank.json'){
                    if(found)throw Error('ZIP包含多份题库JSON，请保留一份');
                    if(flags&1||![0,8].includes(method)||length>MAX_JSON||packed>MAX_ZIP||local+30>central||view.getUint32(local,true)!==0x04034b50)throw Error('题库JSON压缩方式或大小无效');
                    const localName=view.getUint16(local+26,true),localExtra=view.getUint16(local+28,true),start=local+30+localName+localExtra;
                    if(view.getUint16(local+8,true)!==method||start+packed>central||decoder.decode(bytes.subarray(local+30,local+30+localName))!==name)throw Error('ZIP数据越界或目录不一致');
                    found={bytes:bytes.subarray(start,start+packed),method,length,crc};
                }
                cursor=next;
            }
            if(cursor!==end||!found)throw Error('ZIP中没有question-bank.json');
            let output=found.bytes;
            if(found.method===8){
                let stream;try{stream=new Blob([output]).stream().pipeThrough(new DecompressionStream('deflate-raw'));}catch(_){throw Error('浏览器不支持此压缩格式，请解压后导入question-bank.json');}
                const reader=stream.getReader(),chunks=[];let total=0;
                try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>MAX_JSON||total>found.length)throw Error('解压后的题库超过限制');chunks.push(value);}}
                catch(error){await reader.cancel().catch(()=>{});throw error;}
                output=new Uint8Array(total);let position=0;chunks.forEach(chunk=>{output.set(chunk,position);position+=chunk.length;});
            }
            if(output.length!==found.length||crc32(output)!==found.crc)throw Error('ZIP题库校验失败');
            return decoder.decode(output);
        }
        async function importFile(file){
            if(!file||file.size>MAX_ZIP)throw Error('文件大小不能超过32 MiB');
            const bytes=new Uint8Array(await file.arrayBuffer());
            const json=bytes[0]===0x50&&bytes[1]===0x4b?await readZip(bytes):new TextDecoder('utf-8',{fatal:true}).decode(bytes);
            if(encode(json).length>MAX_JSON)throw Error('题库JSON不能超过8 MiB');
            return importPayload(JSON.parse(json.replace(/^\uFEFF/,'')));
        }
        const css=`.sqb-actions button{padding:7px 12px;border:1px solid #e2e8f0;border-radius:8px;background:#fff;color:#1677ff;font-weight:500;cursor:pointer;transition:all .15s ease}.sqb-actions button:hover{background:#eff6ff;border-color:#93c5fd}.sqb-overlay{position:fixed;inset:0;background:rgba(15,23,42,.48);backdrop-filter:blur(4px);z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;font:14px/1.6 -apple-system,BlinkMacSystemFont,'SF Pro Text','PingFang SC','Segoe UI Variable','Microsoft YaHei',sans-serif;color:#0f172a}.sqb-dialog{width:min(1060px,100%);max-height:88vh;background:#f5f7fa;border:1px solid rgba(15,23,42,.08);border-radius:16px;box-shadow:0 24px 64px rgba(15,23,42,.22);display:flex;flex-direction:column;overflow:hidden}.sqb-dialog *{box-sizing:border-box}.sqb-head,.sqb-tools{display:flex;align-items:center;gap:10px;padding:14px 20px;background:#fff;border-bottom:1px solid #e5e9f0;flex-wrap:wrap}.sqb-head h2{font-size:18px;font-weight:600;margin:0;flex:1;color:#0f172a}.sqb-dialog button{border:1px solid #e2e8f0;border-radius:8px;background:#fff;color:#0f172a;padding:7px 13px;cursor:pointer;font:inherit;font-weight:500;transition:all .15s ease}.sqb-dialog button:hover,.sqb-dialog button[aria-current=true]{background:#e6f4ff;border-color:#1677ff;color:#0958d9}.sqb-dialog button:disabled{opacity:.55;cursor:wait}.sqb-tools input{flex:1;min-width:160px;border:1px solid #cbd5e1;border-radius:8px;padding:8px 12px;font:inherit;background:#f8fafc;color:#0f172a}.sqb-tools input:focus{outline:none;border-color:#1677ff;background:#fff;box-shadow:0 0 0 3px rgba(22,119,255,.14)}.sqb-layout{display:grid;grid-template-columns:248px minmax(0,1fr);min-height:280px;overflow:hidden}.sqb-tree,.sqb-content{padding:16px;overflow:auto;max-height:60vh}.sqb-tree{background:#f8fafc;border-right:1px solid #e5e9f0}.sqb-tree h3{font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.03em;color:#64748b;margin:14px 0 6px}.sqb-tree button{display:block;width:100%;text-align:left;margin-bottom:6px;overflow-wrap:anywhere}.sqb-card{background:#fff;border:1px solid #e5e9f0;border-radius:12px;margin:0 0 12px;padding:16px;overflow-wrap:anywhere;box-shadow:0 1px 2px rgba(15,23,42,.03)}.sqb-card h3{margin:0 0 10px;font-size:15px;font-weight:600;color:#0f172a}.sqb-card ul{margin:0 0 12px;padding-left:20px;color:#334155}.sqb-answer{border-radius:8px;background:#ecfdf5;color:#065f46;border:1px solid #a7f3d0;padding:8px 12px;white-space:pre-wrap;font-weight:500}.sqb-unknown{background:#fffbeb;color:#92400e;border-color:#fde68a}.sqb-meta{font-size:12px;color:#64748b}.sqb-footer{padding:10px 20px;color:#64748b;background:#fff;border-top:1px solid #e5e9f0;font-size:12px}.sqb-intro{padding:22px;overflow:auto}.sqb-intro p{margin:0 0 14px;color:#334155}.sqb-pager{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:14px}body.sqb-offline{max-width:1000px;margin:32px auto;padding:0 18px;background:#f5f7fb;color:#0f172a;font:15px/1.7 -apple-system,BlinkMacSystemFont,'SF Pro Text','PingFang SC','Segoe UI Variable','Microsoft YaHei',sans-serif}.sqb-offline a{color:#1677ff}.sqb-offline h1{font-size:24px;font-weight:600}@media(max-width:620px){.sqb-layout{grid-template-columns:1fr}.sqb-tree{max-height:160px;border-right:0;border-bottom:1px solid #e5e9f0}.sqb-content{max-height:45vh}.sqb-overlay{padding:8px}.sqb-head,.sqb-tools{padding:12px}.sqb-dialog{max-height:94vh}}`;
        const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
        const answerLabel=q=>q.status==='confirmed'?q.answer.map(l=>l+'. '+q.options.find(o=>o.label===l).text).join('\n'):q.status==='conflict'?'答案冲突，未用于自动答题':'未得出';
        function htmlQuestion(q,i){return `<article class="sqb-card"><div class="sqb-meta">${escape(q.section)} / ${escape(q.exam)}</div><h3>${i+1}. ${escape(q.title)}</h3><ul>${q.options.map(o=>`<li>${escape(o.label)}. ${escape(o.text)}</li>`).join('')}</ul><div class="sqb-answer ${q.status==='confirmed'?'':'sqb-unknown'}">${escape(answerLabel(q))}</div><div class="sqb-meta">${q.status==='confirmed'?(q.source==='platform'?'平台逐题确认':'导入题库提供'):'未确认正确答案'}</div></article>`;}
        function htmlPage(heading,body,style='style.css'){return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'"><title>${escape(heading)}</title><link rel="stylesheet" href="${style}"><body class="sqb-offline"><h1>${escape(heading)}</h1>${body}</body></html>`;}
        function exportZip(){
            flush();const snapshot=load();if(locked)throw Error('本地题库无法读取');
            const entries=[['question-bank.json',serialize(snapshot)],['style.css',css]], groups=new Map();
            snapshot.questions.forEach(q=>{const k=group(q);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(q);});
            const folder=(value,n)=>`${String(n+1).padStart(3,'0')} ${text(value).replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g,'_').replace(/[. ]+$/,'').slice(0,70)||'未命名'}`;
            const sections=new Map(), links=[];let i=0;
            for(const rows of groups.values()){
                const q=rows[0];if(!sections.has(q.section))sections.set(q.section,sections.size);
                const parts=[folder(q.section,sections.get(q.section)),folder(q.exam,i++)];const name=parts.join('/')+'/index.html';
                entries.push([name,htmlPage(q.exam,'<p><a href="../../index.html">← 返回题库目录</a></p>'+rows.map(htmlQuestion).join(''),'../../style.css')]);
                links.push(`<li>${escape(q.section)} / <a href="${parts.map(encodeURIComponent).join('/')}/index.html">${escape(q.exam)}</a>（${rows.length}题）</li>`);
            }
            entries.push(['index.html',htmlPage('学习题库','<p>按板块和测试名称归档。解压后双击本页，无需联网。未确认的答案显示“未得出”。</p><ul>'+links.join('')+'</ul><p><a href="question-bank.json">结构化题库 JSON（可重新导入）</a> · <a href="FORMAT.txt">格式说明</a></p>')]);
            entries.push(['FORMAT.txt','格式：sclpa-question-bank，version：1。根文件question-bank.json可重新导入。\nquestions为题目数组：section板块、exam测试名、title题干、type(single/multiple/unknown)、options([{label:"A",text:"选项内容"}])、answer(["A"])、status(confirmed/unresolved/conflict)、source(platform/import)。\n导入时不依赖目录、板块或测试名匹配；缺省板块/测试名分别为导入题库/未命名测试。未得出用answer:[]、status:"unresolved"。确认答案必须与选项标签对应，导入答案统一视为导入提供。\n导入JSON最多8 MiB、5000题；ZIP最多32 MiB。支持本脚本导出ZIP、标准存储/Deflate ZIP；不执行导入HTML或脚本。']);
            return zip(entries);
        }
        let styleInstalled=false;
        function installStyle(){if(styleInstalled)return;installUiStyle(css);styleInstalled=true;}
        function node(tag,content,className){const n=document.createElement(tag);if(content!==undefined)n.textContent=content;if(className)n.className=className;return n;}
        function button(label,callback){const b=node('button',label);b.type='button';b.onclick=callback;return b;}
        function close(){if(!modal)return;modal.remove();modal=null;previousFocus?.focus?.({preventScroll:true});previousFocus=null;}
        function dialog(heading){
            close();installStyle();previousFocus=document.activeElement;
            const overlay=node('div',undefined,'sqb-overlay'), box=node('section',undefined,'sqb-dialog'),head=node('header',undefined,'sqb-head'),label=node('h2',heading);
            label.id='sqb-heading';label.tabIndex=-1;box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');box.setAttribute('aria-labelledby',label.id);
            head.append(label,button('关闭',close));box.append(head);overlay.append(box);overlay.onclick=e=>{if(e.target===overlay)close();};
            overlay.onkeydown=e=>{if(e.key==='Escape'){e.stopPropagation();close();}if(e.key==='Tab'){const all=[...box.querySelectorAll('button,input')].filter(n=>!n.disabled);if(!all.length)return;const first=all[0],last=all.at(-1);if(e.shiftKey&&(document.activeElement===first||document.activeElement===label)){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}};
            document.body.append(overlay);modal=overlay;label.focus({preventScroll:true});return box;
        }
        function introduction(after){
            const box=dialog('本地题库：首次使用说明'), body=node('div',undefined,'sqb-intro');
            const lines=['自动保存默认关闭。阅读说明不会自动开启；请回到设置明确勾选后，才会记录之后做过的题。',
                '记录按“专业课/公需课考试 → 具体测试名称 → 题目与选项”归档。只有平台逐题确认的答案才标为正确；AI 猜测、仅显示总分或重试后仍未确认的题，保留题目并显示“未得出”。',
                '题库保存在当前浏览器的脚本管理器中，不上传账号或密钥。更换浏览器、移除脚本或清理管理器数据前，请导出备份。导出的题目内容由你自行保管。',
                '设置里可预览层级、搜索题目，并导出 ZIP。解压后双击 index.html 即可离线阅读；question-bank.json 是可重新导入的标准数据。',
                '可导入相同格式的 JSON 或 ZIP 作为预设题库，无需目录和测试名称一致。自动答题优先精确匹配题干及完整选项；选项重排会重新映射答案，冲突或未得出的答案不会用于答题，未匹配的题才交给 AI。',
                '记录开关关闭不影响已有题库的预览、导出或导入检索。题库最多5000题；题目和导入答案仍需自行核对。'];
            lines.forEach(line=>body.append(node('p',line)));body.append(button('我知道了',()=>{GM_setValue(INTRO,true);close();after?.();}));box.append(body);
        }
        function firstUse(after){if(GM_getValue(INTRO,false)===true)after();else introduction(after);}
        function download(){
            try{const blob=exportZip(),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='学习题库-'+new Date().toISOString().slice(0,10)+'.zip';document.body.append(a);a.click();a.remove();scriptSetTimeout(()=>URL.revokeObjectURL(url),1000);}
            catch(error){showAutomationNotice('导出失败：'+error.message);}
        }
        function chooseFile(onSuccess){
            const input=document.createElement('input');input.type='file';input.accept='.json,.zip,application/json,application/zip';
            input.onchange=async()=>{try{const result=await importFile(input.files?.[0]);showAutomationNotice(`已导入${result.imported}题，题库共${result.total}题；冲突${result.conflicts}题。`,{autoHideMs:8000});onSuccess?.();}catch(error){showAutomationNotice('导入失败，未覆盖题库：'+error.message);}finally{input.value='';}};input.click();
        }
        function open(){firstUse(preview);}
        function preview(){
            const box=dialog('我的题库'), tools=node('div',undefined,'sqb-tools'), search=node('input');search.type='search';search.placeholder='搜索题干、选项或测试名称';search.maxLength=200;search.setAttribute('aria-label','搜索题库');
            const layout=node('div',undefined,'sqb-layout'),tree=node('nav',undefined,'sqb-tree'),content=node('main',undefined,'sqb-content'),footer=node('div',undefined,'sqb-footer');tree.setAttribute('aria-label','板块与测试层级');
            let selected=null,groupPage=0,questionPage=0;tools.append(search,button('导出 ZIP',download),button('导入题库',()=>chooseFile(()=>{if(modal?.contains(box))render();})));layout.append(tree,content);box.append(tools,layout,footer);
            function pager(parent,page,total,onPage){if(total<=PAGE)return;const bar=node('div',undefined,'sqb-pager'),prev=button('上一页',()=>onPage(page-1)),next=button('下一页',()=>onPage(page+1));prev.disabled=page<=0;next.disabled=(page+1)*PAGE>=total;bar.append(prev,node('span',`${page+1}/${Math.ceil(total/PAGE)}`),next);parent.append(bar);}
            function render(){
                const records=load().questions,query=text(search.value),filtered=records.filter(q=>!query||[q.title,q.exam,q.section,...q.options.map(o=>o.text)].some(value=>value.includes(query)));
                const groups=new Map();filtered.forEach(q=>{const k=group(q);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(q);});const entries=[...groups.entries()].sort((a,b)=>a[1][0].section.localeCompare(b[1][0].section)||a[1][0].exam.localeCompare(b[1][0].exam));
                tree.replaceChildren(button('全部题目',()=>{selected=null;questionPage=0;render();}));let lastSection='';
                entries.slice(groupPage*PAGE,(groupPage+1)*PAGE).forEach(([k,rows])=>{if(rows[0].section!==lastSection){lastSection=rows[0].section;tree.append(node('h3',lastSection));}const entry=button(rows[0].exam+`（${rows.length}题）`,()=>{selected=k;questionPage=0;render();});entry.setAttribute('aria-current',String(selected===k));tree.append(entry);});
                pager(tree,groupPage,entries.length,page=>{groupPage=page;render();});const visible=selected?(groups.get(selected)||[]):filtered;
                content.replaceChildren(node('p',selected?`${JSON.parse(selected).join(' / ')} · ${visible.length}题`:`全部题目 · ${visible.length}题`,'sqb-meta'));
                visible.slice(questionPage*PAGE,(questionPage+1)*PAGE).forEach((q,i)=>{const card=node('article',undefined,'sqb-card');card.append(node('div',q.section+' / '+q.exam,'sqb-meta'),node('h3',`${questionPage*PAGE+i+1}. ${q.title}`));const options=node('ul');q.options.forEach(o=>options.append(node('li',o.label+'. '+o.text)));card.append(options,node('div',answerLabel(q),'sqb-answer '+(q.status==='confirmed'?'':'sqb-unknown')),node('div',q.status==='confirmed'?(q.source==='platform'?'平台逐题确认':'导入题库提供'):'未确认正确答案','sqb-meta'));content.append(card);});
                if(!visible.length)content.append(node('p',records.length?'没有匹配的题目。':'题库还没有题目。可开启自动保存，或导入已有题库。'));
                pager(content,questionPage,visible.length,page=>{questionPage=page;render();});footer.textContent=`共${records.length}题 · 已有答案${records.filter(q=>q.status==='confirmed').length}题 · 每页最多${PAGE}题 · 自动保存${enabled()?'已开启':'已关闭'}`;
            }
            search.oninput=()=>{selected=null;questionPage=0;groupPage=0;render();};render();
        }
        function mount(panel){
            installStyle();
            const settings=panel.querySelector('#tab-settings');if(!settings||settings.querySelector('#sqb-record-toggle'))return;
            const section=node('div',undefined,'panel-section'),heading=node('div','本地题库','section-title'),label=node('label'),checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.id='sqb-record-toggle';checkbox.checked=enabled();label.append(checkbox,document.createTextNode(' 自动保存做过的题目与已确认答案'));
            checkbox.onchange=()=>{if(checkbox.checked&&GM_getValue(INTRO,false)!==true){checkbox.checked=false;introduction();return;}GM_setValue(ENABLED,checkbox.checked);if(!checkbox.checked)flush();};
            const actions=node('div');actions.className='sqb-actions';actions.style.display='flex';actions.style.gap='8px';actions.style.flexWrap='wrap';actions.style.marginTop='10px';actions.append(button('预览题库',open),button('导出 ZIP',()=>firstUse(download)),button('导入题库',()=>firstUse(()=>chooseFile())));
            section.append(heading,label,node('p','默认关闭；未确认答案显示“未得出”。导入题库可独立用于自动答题检索。','sqb-meta'),actions,node('div','','sqb-meta'));section.lastChild.id='sqb-status';settings.append(section);
        }
        function reload(){state=null;index=null;positions=null;locked=false;}
        window.addEventListener('pagehide',flush);
        return {enabled,attempt,record,confirmEntries,review,wrong,getWrongAnswers,start,lookup,lookupItem,flush,reload,mount,open,importPayload,importFile,exportZip,snapshot:()=>JSON.parse(JSON.stringify(load())),close};
    }

    function createRuntimeKeepAwake() {
        const status = { running: false, webLock: 'inactive', screenLock: 'inactive' };
        let active = false;
        let epoch = 0;
        let webAbort = null;
        let webRelease = null;
        let screenSentinel = null;
        let screenPending = false;
        let webRetryAt = 0;
        let screenRetryAt = 0;
        const lockName = 'sclpa-study-runtime-' + (crypto.randomUUID?.() || Math.random().toString(36).slice(2));

        function render() {
            const node = document.getElementById('runtime-keep-awake-status');
            if (!node) return;
            node.textContent = !active ? '保活已释放（服务暂停）' :
                '尝试保活：后台锁' + (status.webLock === 'held' ? '已持有' : '未持有') +
                ' / 屏幕唤醒锁' + (status.screenLock === 'held' ? '已持有' : document.hidden ? '后台不可持有' : '未持有');
        }
        function releaseScreen() {
            const sentinel = screenSentinel;
            screenSentinel = null;
            status.screenLock = 'inactive';
            if (sentinel) Promise.resolve(sentinel.release()).catch(() => {});
        }
        function release() {
            active = false;
            status.running = false;
            epoch++;
            webAbort?.abort();
            webAbort = null;
            webRelease?.();
            webRelease = null;
            status.webLock = 'inactive';
            releaseScreen();
            render();
        }
        function requestWebLock() {
            if (!active || webAbort || performance.now() < webRetryAt) return;
            if (!navigator.locks?.request) { status.webLock = 'unsupported'; return; }
            const generation = epoch;
            const abort = new AbortController();
            webAbort = abort;
            status.webLock = 'pending';
            navigator.locks.request(lockName, { mode: 'shared', signal: abort.signal }, async lock => {
                if (!lock || !active || generation !== epoch) return;
                status.webLock = 'held';
                render();
                await new Promise(resolve => { webRelease = resolve; });
            }).catch(() => {
                if (active && generation === epoch) status.webLock = 'unavailable';
            }).finally(() => {
                if (webAbort !== abort) return;
                webAbort = null;
                webRelease = null;
                status.webLock = active ? 'unavailable' : 'inactive';
                webRetryAt = performance.now() + 30000;
                render();
            });
        }
        async function requestScreenLock() {
            if (!active || document.hidden || screenPending || screenSentinel || performance.now() < screenRetryAt) return;
            if (!navigator.wakeLock?.request) { status.screenLock = 'unsupported'; return; }
            const generation = epoch;
            screenPending = true;
            status.screenLock = 'pending';
            try {
                const sentinel = await navigator.wakeLock.request('screen');
                if (!active || generation !== epoch || document.hidden) {
                    await sentinel.release();
                    return;
                }
                screenSentinel = sentinel;
                status.screenLock = 'held';
                sentinel.addEventListener('release', () => {
                    if (screenSentinel !== sentinel) return;
                    screenSentinel = null;
                    status.screenLock = active ? 'released' : 'inactive';
                    screenRetryAt = performance.now() + 30000;
                    render();
                });
            } catch (_) {
                if (active && generation === epoch) status.screenLock = 'unavailable';
                screenRetryAt = performance.now() + 30000;
            } finally {
                screenPending = false;
                render();
            }
        }
        function sync() {
            if (!isServiceActive) { if (active) release(); else render(); return; }
            if (!active) { active = true; status.running = true; epoch++; webRetryAt = 0; screenRetryAt = 0; }
            requestWebLock();
            requestScreenLock();
            render();
        }
        nativeDocAddEventListener('visibilitychange', () => {
            if (document.hidden) releaseScreen();
            else { screenRetryAt = 0; sync(); }
        });
        document.addEventListener('resume', sync);
        window.addEventListener('pageshow', sync);
        window.addEventListener('pagehide', release);
        window.__sclpaRuntimeKeepAwake = status;
        return { sync, release };
    }

    function createBackgroundScheduler() {
        const nativeTimeout = window.setTimeout.bind(window);
        const nativeClearTimeout = window.clearTimeout.bind(window);
        const jobs = new Map();
        const status = { mode: 'native', frozen: false, callbacks: 0, pending: 0 };
        let sequence = 0;
        let worker = null;
        let workerUrl = null;
        let fallbackTimer = null;
        let dispatching = false;
        const clock = () => performance.now();

        function arm() {
            status.pending = jobs.size;
            if (dispatching) return;
            let next = Infinity;
            if (!status.frozen) for (const job of jobs.values()) next = Math.min(next, job.due);
            const delay = Number.isFinite(next) ? Math.max(10, next - clock()) : null;
            if (worker) {
                worker.postMessage({ delay });
            } else {
                if (fallbackTimer !== null) nativeClearTimeout(fallbackTimer);
                fallbackTimer = delay === null ? null : nativeTimeout(dispatch, delay);
            }
        }

        function dispatch() {
            if (status.frozen) return;
            const now = clock();
            dispatching = true;
            for (const [id, job] of Array.from(jobs)) {
                if (!jobs.has(id) || job.due > now) continue;
                if (job.interval) job.due = now + job.delay;
                else jobs.delete(id);
                try {
                    job.callback.apply(window, job.args);
                    status.callbacks++;
                } catch (error) {
                    console.error('[Script] 后台任务执行失败：', error);
                    notifyBackgroundException('scheduler-error');
                }
            }
            dispatching = false;
            arm();
        }

        function releaseWorkerUrl() {
            if (workerUrl) URL.revokeObjectURL(workerUrl);
            workerUrl = null;
        }
        try {
            workerUrl = URL.createObjectURL(new Blob([
                "let timer=null;onmessage=e=>{if(timer!==null)clearTimeout(timer);timer=null;if(e.data.delay!==null)timer=setTimeout(()=>postMessage('tick'),e.data.delay)};postMessage('ready');"
            ], { type: 'text/javascript' }));
            worker = new Worker(workerUrl);
            status.mode = 'worker';
            worker.onmessage = event => {
                if (event.data === 'ready') releaseWorkerUrl();
                else if (event.data === 'tick') dispatch();
            };
            worker.onerror = () => {
                worker.terminate();
                worker = null;
                status.mode = 'native';
                releaseWorkerUrl();
                console.warn('[Script] 当前页面不允许后台调度，已退回普通计时。');
                notifyBackgroundException('scheduler-fallback');
                arm();
            };
        } catch (error) {
            worker = null;
            notifyBackgroundException('scheduler-fallback');
            releaseWorkerUrl();
        }

        function schedule(callback, delay, interval, args) {
            if (typeof callback !== 'function') throw new TypeError('后台任务必须是函数');
            const id = --sequence;
            const milliseconds = Math.max(interval ? 10 : 0, Number(delay) || 0);
            jobs.set(id, { callback, args, delay: milliseconds, interval, due: clock() + milliseconds });
            arm();
            return id;
        }
        function clear(id) {
            jobs.delete(id);
            arm();
        }
        function resetArticleClocks() {
            for (const record of window.__sclpaArticleTimingEngine?.records?.values() || []) {
                record.lastTick = clock();
                record.carry = 0;
            }
        }
        nativeDocAddEventListener('freeze', () => {
            notifyBackgroundException('page-frozen');
            status.frozen = true;
            resetArticleClocks();
            arm();
        });
        document.addEventListener('resume', () => {
            status.frozen = false;
            resetArticleClocks();
            const now = clock();
            for (const job of jobs.values()) if (job.interval) job.due = now + job.delay;
            arm();
        });
        const resumeScheduler = () => {
            if (status.frozen) {
                status.frozen = false;
                resetArticleClocks();
                const now = clock();
                for (const job of jobs.values()) if (job.interval) job.due = now + job.delay;
            }
            arm();
        };
        nativeDocAddEventListener('visibilitychange', () => { if (!document.hidden) resumeScheduler(); });
        window.addEventListener('pageshow', resumeScheduler);
        window.addEventListener('pagehide', event => {
            if (event.persisted) return;
            jobs.clear();
            status.pending = 0;
            worker?.terminate();
            if (fallbackTimer !== null) nativeClearTimeout(fallbackTimer);
            releaseWorkerUrl();
        });
        window.__sclpaBackgroundScheduler = status;
        return {
            setTimeout: (callback, delay, ...args) => schedule(callback, delay, false, args),
            setInterval: (callback, delay, ...args) => schedule(callback, delay, true, args),
            clear
        };
    }

    // ===================================================================================
    // --- 辅助函数 (Helper Functions) ---
    // ===================================================================================

    /**
     * Find element by selector and text content
     * @param {string} selector - CSS selector.
     * @param {string} text - The text to match.
     * @returns {HTMLElement|null}
     */
    function findElementByText(selector, text) {
        try {
            return Array.from(document.querySelectorAll(selector)).find(el => el.innerText.trim() === text.trim());
        } catch (e) {
            console.error(`[Script Error] findElementByText failed for selector "${selector}" with text "${text}":`, e);
            return null;
        }
    }

    /**
     * Safely click an element
     * @param {HTMLElement} element - The element to click.
     */
    function clickElement(element) {
        if (element && typeof element.click === 'function') {
            debugLog('[Script] Clicking element:', element);
            element.click();
        } else {
            console.warn('[Script] Attempted to click a non-existent or unclickable element:', element);
        }
    }

    /**
     * Hook a method on a given object.
     * @param {Object} object The object to hook the method on.
     * @param {string} methodName The name of the method to hook (e.g., 'setTimeout').
     * @param {(original: Function) => Function} hooker A function that receives the original function and returns a new function.
     */
    function hook(object, methodName, hooker) {
        const original = object[methodName];
        if (typeof original === 'function') {
            object[methodName] = hooker(original);
            debugLog(`[Script] Successfully hooked ${methodName}`);
        } else {
            console.warn(`[Script] Failed to hook ${methodName}: original is not a function.`);
        }
    }

    /**
     * Detects the visible result dialog supplied by the examination page.
     * A failed result triggers the auto-retry closed loop (or manual review
     * once the retry limit is reached).
     */
    function isElementVisible(element) {
        return Boolean(element && element.getClientRects().length > 0);
    }

    function resultTipTextIsFailure(text) {
        return /考试未通过|未通过|考试不合格|不合格|没有通过/.test(String(text || ''));
    }

    function hasFailedExamResult() {
        const resultTip = document.querySelector('.result-tip-content');
        return Boolean(resultTip && isElementVisible(resultTip) && resultTipTextIsFailure(resultTip.innerText));
    }

    // ===================================================================================
    // --- 考试自动重试闭环 (Exam Auto-Retry Closed Loop) ---
    // ===================================================================================

    const EXAM_CORRECTION_SYSTEM_PROMPT =
        '你是执业药师考试答题助手。以下题目已由复核页确认回答错误，并附有历轮确认错答。' +
        '单选题排除所有已确认错误的选项；多选题排除已确认错误的完整组合，但不能据此认定组合中每个选项都错误。' +
        '未及格轮次作答仅供参考，不代表每题均错误。请重新判断并给出答案。' +
        '只输出一行一道，格式为“序号.字母选项”（多选连续字母），不要输出解释。';

    const EXAM_NO_REVIEW_CORRECTION_SYSTEM_PROMPT =
        '你是执业药师考试答题助手。以下提供历次未及格考试的作答记录；缺少逐题复核，不能把每道题的历史选项都认定为错误。' +
        '仅排除另行标明的已确认错答：单选排除对应选项，多选排除完整组合，不能排除组合中的所有单个选项。' +
        '结合所有历轮记录重新判断答案。只输出一行一道，格式为“序号.字母选项”（多选连续字母），不要输出解释。';

    function normalizeExamRetryLimit(value) {
        const parsed = Number(value);
        return value === '' || value === null || !Number.isFinite(parsed) ? 3 : Math.max(0, Math.min(3, Math.trunc(parsed)));
    }

    function questionHistoryKey(question) {
        return JSON.stringify([question.title, question.options]);
    }

    function canonicalAnswer(value) {
        return [...new Set(normalizeAnswerLetters(value))].sort().join('');
    }

    function recordAttemptAnswer(history, question, answer) {
        const letters = canonicalAnswer(answer);
        if (!letters) return;
        const key = questionHistoryKey(question);
        const entries = history.get(key) || [];
        if (!entries.some(entry => entry.round === examAttemptCount && entry.answer === letters)) {
            entries.push({ round: examAttemptCount, answer: letters });
            history.set(key, entries);
        }
    }

    function describeAttemptHistory(history, question) {
        return (history.get(questionHistoryKey(question)) || [])
            .map(entry => '第' + entry.round + '轮：' + entry.answer).join('；') || '无';
    }

    function isConfirmedWrongAnswer(question, answer) {
        const letters = canonicalAnswer(answer);
        if ((confirmedWrongAnswers.get(questionHistoryKey(question)) || []).some(entry => entry.answer === letters)) {
            return true;
        }
        return questionBank.getWrongAnswers(question).includes(letters);
    }

    function buildRetryHistoryContext(items) {
        const lines = Array.from(items).map((item, index) => {
            const question = {
                title: getNormalizedQuestionTitle(item),
                options: Array.from(item.querySelectorAll('.examination-check-item')).map(option => option.innerText.trim()).filter(Boolean)
            };
            const memDesc = describeAttemptHistory(confirmedWrongAnswers, question);
            const memWrong = (confirmedWrongAnswers.get(questionHistoryKey(question)) || []).map(e => e.answer);
            const extraBankWrong = questionBank.getWrongAnswers(question).filter(a => !memWrong.includes(a));
            const wrong = memDesc !== '无' && extraBankWrong.length
                ? `${memDesc}；历史题库：${extraBankWrong.join('、')}`
                : memDesc !== '无'
                    ? memDesc
                    : extraBankWrong.length
                        ? extraBankWrong.join('、')
                        : '无';
            const failed = describeAttemptHistory(failedAttemptAnswers, question);
            return wrong === '无' && failed === '无' ? '' :
                '第' + (index + 1) + '题：已确认错答：' + wrong + '；未及格轮次作答（未逐题确认）：' + failed;
        }).filter(Boolean);
        return lines.length ? '\n\n重试历史：单选排除已确认错答；多选只排除已确认错误的完整组合。未逐题确认的作答仅供参考。\n' + lines.join('\n') : '';
    }

    function loadExamAnswerMemory() {
        try {
            const raw = GM_getValue('sclpa_exam_answer_memory', '');
            const object = raw ? JSON.parse(raw) : {};
            return new Map(Object.entries(object));
        } catch (e) {
            return new Map();
        }
    }

    function persistExamAnswerMemory() {
        try {
            GM_setValue('sclpa_exam_answer_memory', JSON.stringify(Object.fromEntries(examAnswerMemory)));
        } catch (e) {
            console.warn('[Script] 保存考试答案记忆失败：', e);
        }
    }

    let examInvalidAnswerAttempts = 0;

    function resetExamRetryState(reason) {
        aiBatchGeneration++;
        if (reason) debugLog(`[Script] 重置考试自动重试状态：${reason}`);
        examAttemptCount = 0;
        examInvalidAnswerAttempts = 0;
        examRetryChainActive = false;
        isHandlingExamResult = false;
        lastAttemptData.clear();
        confirmedWrongAnswers.clear();
        failedAttemptAnswers.clear();
        if (examAnswerMemory.size > 0) {
            examAnswerMemory.clear();
            persistExamAnswerMemory();
        }
    }

    /**
     * 从题目元素中提取去序号的题目文本，作为跨重试轮次记忆答案的稳定键。
     */
    function getNormalizedQuestionTitle(item) {
        const titleElement = item.querySelector('.examination-body-title');
        if (!titleElement) return '';
        return titleElement.innerText.trim()
            .replace(/^\s*\d+\s*[、.．:：)）]\s*/, '')
            .trim();
    }

    function getRememberedAnswerForItem(item) {
        const title = getNormalizedQuestionTitle(item);
        return title ? (examAnswerMemory.get(title) || '') : '';
    }

    function getAnswerChannelMode() {
        return String(GM_getValue('sclpa_answer_channel', 'bank_plus_ai') || 'bank_plus_ai');
    }

    function getPreferredAnswerForItem(item) {
        const mode = getAnswerChannelMode();
        const bank = mode === 'ai_only' ? null : questionBank.lookupItem(item, true);
        const remembered = getRememberedAnswerForItem(item);
        if (bank && bank.source === 'platform') return bank.answer;
        return (examRetryChainActive ? remembered : '') || (bank && bank.answer) || remembered || '';
    }

    function normalizeAnswerLetters(value) {
        if (!value) return '';
        const letters = String(value).match(/[A-Za-z]/g);
        return letters ? letters.join('').toUpperCase() : '';
    }

    /**
     * 解析“1.A / 2.ABC / 3：B”这类答案为 {序号: 字母} 映射。
     */
    function parseAnswersToMap(answerText) {
        const map = new Map();
        String(answerText || '').split('\n').forEach(rawLine => {
            const line = rawLine.replace(/[*`]/g, '').trim();
            const match = line.match(/^(?:第\s*)?(\d+)\s*(?:题\s*[.．:：、)）]?|[.．:：、)）])\s*(?:答案[:：\s]*)?([A-Za-z](?:[\s,，、]*[A-Za-z])*)/);
            if (match) {
                const letters = match[2].replace(/[^A-Za-z]/g, '').toUpperCase();
                if (letters) map.set(parseInt(match[1], 10), letters);
            }
        });
        return map;
    }

    /**
     * 按完整文本查找按钮，兼容 <button><span>文本</span></button> 等多种结构。
     */
    function findButtonByExactText(text) {
        const candidates = [
            findElementByText('button span', text),
            findElementByText('button', text),
            findElementByText('span', text)
        ];
        for (const element of candidates) {
            if (!element) continue;
            const button = element.tagName === 'BUTTON' ? element : element.closest('button');
            if (button) return button;
        }
        return null;
    }

    /**
     * 等待“纠错查看”复核页渲染完成（出现错题标记或上次答案元素）。
     */
    function waitForReviewPage(timeoutMs = 12000, pollMs = 500) {
        return new Promise((resolve) => {
            const startedAt = Date.now();
            const timer = scriptSetInterval(() => {
                const reviewVisible = document.querySelector('.examination-body-item .details-state') ||
                    document.querySelector('.examination-body-item .examination-details em');
                if (reviewVisible || Date.now() - startedAt > timeoutMs) {
                    scriptClearInterval(timer);
                    resolve(Boolean(reviewVisible));
                }
            }, pollMs);
        });
    }

    /**
     * 考试未通过后的统一处理：未达重试上限则进入自动重试闭环；
     * 已达上限则记录失败并放弃该场，继续处理其他考试（不等待人工复核）。
     */
    function handleFailedExamResult() {
        if (isHandlingExamResult) return;
        isHandlingExamResult = true;

        const maxRetries = normalizeExamRetryLimit(GM_getValue('sclpa_exam_max_retries', 3));
        if (maxRetries <= 0 || examAttemptCount >= maxRetries) {
            console.warn(`[Script] 考试未通过，已达自动重试上限（${examAttemptCount}/${maxRetries}），放弃该场继续下一场。`);
            const reviewButton = findButtonByExactText('纠错查看') || findButtonByExactText('查看答案') || findButtonByExactText('查看错题') || findButtonByExactText('错题查看');
            const alreadyVisible = Array.from(document.querySelectorAll('.examination-body-item .details-state')).some(isElementVisible);
            if (questionBank.enabled() && reviewButton && !alreadyVisible) {
                const generation = aiBatchGeneration;
                clickElement(reviewButton);
                waitForReviewPage().then(found => {
                    if (!isServiceActive || aiBatchGeneration !== generation) return;
                    if (found) questionBank.review();
                    recordFailedExamAndContinue();
                });
            } else { questionBank.review(); recordFailedExamAndContinue(); }
            return;
        }

        isSubmittingExam = false;
        isAiAnswerPending = false;
        examRetryChainActive = true;
        examAttemptCount++;
        debugLog(`[Script] 检测到考试未通过，启动自动重试闭环（第 ${examAttemptCount}/${maxRetries} 次）。`);

        // 若复核页已经可见（部分平台交卷后直接展示错题），则无需点击“纠错查看”。
        const reviewAlreadyVisible = Array.from(document.querySelectorAll('.examination-body-item .details-state'))
            .some(element => isElementVisible(element));
        if (reviewAlreadyVisible) {
            debugLog('[Script] 纠错复核页已可见，直接提取错题。');
            collectReviewAnswersAndCorrect();
            return;
        }

        const reviewButton = findButtonByExactText('纠错查看') ||
            findButtonByExactText('查看答案') ||
            findButtonByExactText('查看错题') ||
            findButtonByExactText('错题查看');
        if (!reviewButton) {
            console.warn('[Script] 未找到“纠错查看 / 查看答案”按钮，改用上一轮答案组合请求 AI 修正。');
            attemptRetryWithoutReview();
            return;
        }
        debugLog('[Script] 点击“纠错查看 / 查看答案”，进入纠错复核页提取错题。');
        clickElement(reviewButton);

        const reviewGeneration = aiBatchGeneration;
        waitForReviewPage().then(found => {
            if (!isServiceActive || aiBatchGeneration !== reviewGeneration) return;
            if (!found) {
                console.warn('[Script] 未检测到纠错复核页，改用上一轮答案组合请求 AI 修正。');
                attemptRetryWithoutReview();
                return;
            }
            collectReviewAnswersAndCorrect();
        });
    }

    /**
     * 从纠错复核页提取错题与答对题目，把答对的答案保留进记忆，
     * 将错题回传 AI 获取修正答案，然后点击“返回”回到考试列表继续下一场。
     */
    function collectReviewAnswersAndCorrect() {
        const correctionGeneration = aiBatchGeneration;
        const correctionRoute = window.location.hash;
        const correctionCurrent = () => isServiceActive && aiBatchGeneration === correctionGeneration && window.location.hash === correctionRoute;
        const items = Array.from(document.querySelectorAll('.examination-body-item'));
        if (items.length === 0) {
            console.warn('[Script] 纠错复核页没有题目元素，改用上一轮答案组合请求 AI 修正。');
            attemptRetryWithoutReview();
            return;
        }

        questionBank.review();

        const reviewQuestions = items.map((item, index) => {
            const dangerState = item.querySelector('.details-state.danger');
            const isWrong = Boolean(dangerState && dangerState.innerText.includes('回答错误'));
            const title = getNormalizedQuestionTitle(item) || item.querySelector('.examination-body-title')?.innerText.trim() || `题目${index + 1}`;
            const options = Array.from(item.querySelectorAll('.examination-check-item'))
                .map(option => option.innerText.trim())
                .filter(Boolean);
            const previousAnswer = item.querySelector('.examination-details em')?.innerText.trim() || '';
            return { index: index + 1, title, options, previousAnswer, isWrong };
        });

        // 答对的题目直接保留其上次答案，避免重试时被 AI 改错。
        reviewQuestions.forEach(question => {
            if (!question.isWrong && question.previousAnswer) {
                examAnswerMemory.set(question.title, normalizeAnswerLetters(question.previousAnswer));
            }
        });

        const wrongQuestions = reviewQuestions.filter(question => question.isWrong);
        wrongQuestions.forEach(question => {
            recordAttemptAnswer(confirmedWrongAnswers, question, question.previousAnswer);
            examAnswerMemory.delete(question.title);
        });
        if (wrongQuestions.length === 0) {
            debugLog('[Script] 纠错复核页未标记“回答错误”的题目，直接返回考试列表。');
            persistExamAnswerMemory();
            returnToExamListAfterReview();
            return;
        }

        const mode = getAnswerChannelMode();
        const bankCorrections = new Map();
        const unansweredWrong = wrongQuestions.filter(question => {
            if (mode === 'ai_only') return true;
            const answer = questionBank.lookup(question);
            if (!answer) return true;
            bankCorrections.set(question.index, answer);
            return false;
        });
        if (mode === 'bank_only' && unansweredWrong.length) {
            showAutomationNotice(`仅题库模式：${unansweredWrong.length} 道错题未命中本地题库，已跳过 AI 纠错。`);
            recordFailedExamAndContinue('仅题库模式未命中');
            return;
        }
        const correctionRequest = unansweredWrong.length
            ? askAiForAnswer(buildCorrectionPrompt(unansweredWrong), EXAM_CORRECTION_SYSTEM_PROMPT)
            : Promise.resolve('');
        correctionRequest.then(correctionText => {
            if (!correctionCurrent()) return;
            const correctedMap = parseAnswersToMap(correctionText);
            bankCorrections.forEach((answer, number) => correctedMap.set(number, answer));
            let applied = 0;
            wrongQuestions.forEach(question => {
                const letters = correctedMap.get(question.index);
                if (letters && !isConfirmedWrongAnswer(question, letters)) {
                    examAnswerMemory.set(question.title, letters);
                    applied++;
                } else {
                    console.warn(`[Script] AI 未返回第 ${question.index} 题的修正答案（原答案 ${question.previousAnswer || '无'} 不保留）。`);
                }
            });
            persistExamAnswerMemory();
            debugLog(`[Script] AI 修正完成，已更新 ${applied} 道错题答案，返回考试列表继续作答。`);
            returnToExamListAfterReview();
        }).catch(error => {
            if (!correctionCurrent()) return;
            console.warn('[Script] AI 纠错请求失败，放弃该场继续下一场：', error);
            recordFailedExamAndContinue();
        });
    }

    function buildCorrectionPrompt(wrongQuestions) {
        const lines = wrongQuestions.map(question => {
            const optionLines = question.options.map(option => `  ${option}`).join('\n');
            return `第${question.index}题：${question.title}\n选项：\n${optionLines}\n历轮已确认错答：${describeAttemptHistory(confirmedWrongAnswers, question)}\n未及格轮次作答（未逐题确认）：${describeAttemptHistory(failedAttemptAnswers, question)}`;
        });
        return [
            '以下题目由复核页确认答错；请结合所有历轮记录排除已确认错答，重新判断答案。',
            '',
            ...lines,
            '',
            '请按上述题目序号输出答案，格式：序号.字母选项（多选连续，如 2.ABC）。'
        ].join('\n');
    }

    /**
     * 无纠错复核页时的修正提示词：把上一轮作答的答案组合发给 AI，指出组合有问题。
     */
    function buildNoReviewCorrectionPrompt() {
        const entries = Array.from(lastAttemptData.values());
        entries.forEach(data => {
            recordAttemptAnswer(failedAttemptAnswers, data, data.answer);
            examAnswerMemory.delete(data.title);
        });
        const lines = entries.map((data, index) => {
            const optionLines = data.options.map(option => `  ${option}`).join('\n');
            return `第${index + 1}题：${data.title}\n选项：\n${optionLines}\n历轮未及格考试作答（未逐题确认）：${describeAttemptHistory(failedAttemptAnswers, data)}\n历轮已确认错答：${describeAttemptHistory(confirmedWrongAnswers, data)}`;
        });
        return [
            '以下是历次未及格考试的作答记录。缺少逐题复核，不能把所有历史作答都认定为错误；仅排除已确认错答。',
            '',
            ...lines,
            '',
            '请按上述题目序号输出答案，格式：序号.字母选项（多选连续，如 2.ABC）。'
        ].join('\n');
    }

    /**
     * 没有纠错复核页时的重试路径：把上一轮答案组合回传 AI 修正后，
     * 返回考试列表从“待考试”第一个重新作答。
     */
    function attemptRetryWithoutReview() {
        const correctionGeneration = aiBatchGeneration;
        const correctionRoute = window.location.hash;
        const correctionCurrent = () => isServiceActive && aiBatchGeneration === correctionGeneration && window.location.hash === correctionRoute;
        if (lastAttemptData.size === 0) {
            console.warn('[Script] 无纠错复核页且无上一轮作答记录，放弃该场继续下一场。');
            recordFailedExamAndContinue();
            return;
        }
        if (getAnswerChannelMode() === 'bank_only') {
            showAutomationNotice('仅题库模式：无复核页时不调用 AI 纠错，跳过本场。');
            recordFailedExamAndContinue('仅题库模式未命中');
            return;
        }
        debugLog(`[Script] 未找到纠错复核页，改用上一轮答案组合请求 AI 修正（共 ${lastAttemptData.size} 题）。`);
        askAiForAnswer(buildNoReviewCorrectionPrompt(), EXAM_NO_REVIEW_CORRECTION_SYSTEM_PROMPT).then(correctionText => {
            if (!correctionCurrent()) return;
            const correctedMap = parseAnswersToMap(correctionText);
            let applied = 0;
            Array.from(lastAttemptData.values()).forEach((data, index) => {
                const letters = correctedMap.get(index + 1);
                if (letters && !isConfirmedWrongAnswer(data, letters)) {
                    examAnswerMemory.set(data.title, letters);
                    applied++;
                } else {
                    console.warn(`[Script] AI 未返回第 ${index + 1} 题的修正答案（不保留旧组合，重试时由 AI 重答）。`);
                }
            });
            persistExamAnswerMemory();
            debugLog(`[Script] 无复核页纠错完成，已更新 ${applied} 道题答案，返回考试列表继续作答。`);
            returnToExamListAfterReview();
        }).catch(error => {
            if (!correctionCurrent()) return;
            console.warn('[Script] AI 纠错请求失败，放弃该场继续下一场：', error);
            recordFailedExamAndContinue();
        });
    }

    /**
     * 记录重试耗尽仍未通过的场次，跳过该场，返回考试列表继续处理其他考试。
     */
    function recordFailedExamAndContinue(reason = '多次重试未通过') {
        isSubmittingExam = false;
        isAiAnswerPending = false;
        const signature = lastStartedExamSignature || '';
        const displayName = signature ? signature.split('\n')[0].trim().slice(0, 50) : '未知考试';
        if (signature) exhaustedExamSignatures.add(signature);
        notifyBackgroundException('exam-failed');
        failedExamSummary.push({ name: displayName, attempts: examAttemptCount, reason });
        console.warn(`[Script] 已跳过本轮试卷：${displayName}（${reason}），继续处理其他考试。`);
        lastAttemptData.clear();
        resetExamRetryState(`跳过本轮试卷：${reason}`);
        returnToExamListAfterReview();
    }

    /**
     * 全部考试处理完成后的提示（只提示一次，仅在存在失败场次时弹窗）。
     */
    function notifyExamBatchFinished() {
        if (examSummaryNotified) return;
        examSummaryNotified = true;
        if (failedExamSummary.length > 0) {
            const detailLines = failedExamSummary.map(item => `· ${item.name || '未知考试'}（${item.reason || '未通过'}）`);
            const summaryText = `本轮考试已处理完成，以下 ${failedExamSummary.length} 场试卷在本轮中跳过，请自行核对：\n${detailLines.join('\n')}`;
            console.warn(`[Script] ${summaryText}`);
            showAutomationNotice(summaryText);
            failedExamSummary = [];
        } else {
            debugLog('[Script] 全部考试处理完成，本批次均已通过。');
        }
        if (!isAllInOneMode) maybeShowDonatePrompt('本批次考试已处理完成！');
    }

    /**
     * 复核页没有“重新考试”按钮：点击页面上的“返回”回到考试列表，
     * 由主循环从“待考试”第一个（即刚答错的那场）继续自动开始作答。
     * 保持失败处理占位，直到离开复核视图后再放行。
     */
    function returnToExamListAfterReview() {
        // 保持 isHandlingExamResult 为 true，避免切换期间失败弹窗/复核页残留被重复处理。
        isHandlingExamResult = true;

        const backButton = findButtonByExactText('返回') ||
            findButtonByExactText('返回上一页') ||
            findButtonByExactText('返回列表') ||
            findButtonByExactText('重新考试') || // 兼容个别平台存在“重新考试”按钮的情况
            findButtonByExactText('重新作答') ||
            findButtonByExactText('重考');
        if (backButton) {
            debugLog('[Script] 点击“返回”，回到考试列表继续下一场作答。');
            clickElement(backButton);
        } else {
            console.warn('[Script] 未找到“返回”按钮，直接导航回考试列表。');
            window.location.href = currentExamListRoute;
        }
        currentQuestionBatchText = ''; // 确保新一轮题目会被重新处理

        // 兜底：点击“返回”后若仍停留在考试页（例如回到结果页），强制返回考试列表。
        scriptSetTimeout(() => {
            if (window.location.hash.toLowerCase().includes('/examination')) {
                debugLog(`[Script] 点击“返回”后仍停留在考试页，直接导航回考试列表：${currentExamListRoute}`);
                window.location.href = currentExamListRoute;
            }
        }, 2500);

        const startedAt = Date.now();
        const releaseTimer = scriptSetInterval(() => {
            const reviewVisible = Array.from(document.querySelectorAll('.examination-body-item .details-state'))
                .find(element => element.offsetParent !== null);
            const failureDialogVisible = hasFailedExamResult();
            if ((!reviewVisible && !failureDialogVisible) || Date.now() - startedAt > 15000) {
                scriptClearInterval(releaseTimer);
                isHandlingExamResult = false;
                if (reviewVisible || failureDialogVisible) {
                    console.warn('[Script] 等待离开复核页超时，已放行失败处理（若失败弹窗仍存在将再次进入重试链）。');
                }
            }
        }, 1000);
    }

    /**
     * 考试通过后的收尾：确保考试导航上下文，
     * 若平台未自动跳转则直接返回考试列表，让主循环继续开始下一场考试。
     */
    function proceedAfterExamPassed() {
        questionBank.review();
        questionBank.flush();
        // 确保返回考试列表后仍按“考试”流程处理，而不是被当作课程流程跳回课程页。
        GM_setValue('sclpa_nav_context', 'exam');
        currentNavContext = 'exam';

        scriptSetTimeout(() => {
            if (window.location.hash.toLowerCase().includes('/examination')) {
                debugLog(`[Script] 考试结果页未自动跳转，直接返回考试列表：${currentExamListRoute}`);
                window.location.href = currentExamListRoute;
            } else {
                debugLog('[Script] 考试完成后平台已自动跳转，主循环继续。');
            }
        }, 2500);
    }

    /**
     * Intelligently determine if "unfinished" tab is active (compatible with professional and public courses)
     * @param {HTMLElement} tabElement - The tab element to check.
     * @returns {boolean}
     */
    function isUnfinishedTabActive(tabElement) {
        if (!tabElement) return false;
        return tabElement.classList.contains('active-radio-tag') || tabElement.classList.contains('radio-tab-tag-ed');
    }

    function getPublicCourseCategoryTabs() {
        return Array.from(document.querySelectorAll('.tabsList .radioBodx .radio-tab-tag'));
    }

    function getPublicCourseUnfinishedTab() {
        return Array.from(document.querySelectorAll('.tabsList .radio-box .radio-tab-tag'))
            .find(tab => tab.innerText.trim() === '未完成') || findElementByText('div.radio-tab-tag', '未完成');
    }

    function schedulePublicCourseListAction(callback, delay) {
        if (publicCourseListActionPending) return;
        publicCourseListActionPending = true;
        scriptSetTimeout(() => {
            publicCourseListActionPending = false;
            callback();
        }, delay);
    }

    function moveToNextPublicCourseCategory() {
        const publicTarget = GM_getValue('sclpa_public_target', 'video');
        if (publicCourseTraversalTarget !== publicTarget) {
            publicCourseTraversalTarget = publicTarget;
            exhaustedPublicCourseCategories.clear();
        }

        const categories = getPublicCourseCategoryTabs();
        const currentIndex = categories.findIndex(tab => tab.classList.contains('radio-tab-tag-ed'));
        if (categories.length === 0 || currentIndex < 0) {
            console.warn('[Script] 未找到公需课分类标签，无法切换到下一分类。');
            return false;
        }

        const currentCategory = categories[currentIndex].innerText.trim();
        exhaustedPublicCourseCategories.add(`${publicTarget}:${currentCategory}`);
        const followingCategories = [
            ...categories.slice(currentIndex + 1),
            ...categories.slice(0, currentIndex)
        ];
        const nextCategory = followingCategories.find(tab =>
            !exhaustedPublicCourseCategories.has(`${publicTarget}:${tab.innerText.trim()}`)
        );

        if (!nextCategory) {
            debugLog(`[Script] 公需课-${publicTarget} 的所有分类均未找到未完成内容，停止切换。`);
            return false;
        }

        debugLog(`[Script] 当前分类“${currentCategory}”没有未完成内容，切换到“${nextCategory.innerText.trim()}”。`);
        clickElement(nextCategory);
        schedulePublicCourseListAction(() => handleCourseListPage('公需课'), 1500);
        return true;
    }

    // ===================================================================================
    // --- 全能托管 (All-in-one workflow) ---
    // ===================================================================================

    function getAllInOnePhase() {
        return ALL_IN_ONE_PHASES.find(phase => phase.id === allInOnePhase) || null;
    }

    async function notifyBackgroundException(kind, force = false) {
        const message = backgroundAlarmMessages[kind];
        if (!message || (!force && !document.hidden)) return false;
        const now = Date.now();
        let last = backgroundAlarmTimes.get(kind) || 0;
        try { last = Math.max(last, Number(sessionStorage.getItem('sclpa-alarm:' + kind)) || 0); } catch (_) {}
        if (!force && (now - last < 300000 || backgroundNotificationsPending.has(kind))) return false;
        if (!force) backgroundNotificationsPending.add(kind);
        showAutomationNotice(message);
        const tag = 'sclpa-learning-' + kind + '-' + now + '-' + (++backgroundNotificationSequence);
        const markAccepted = () => {
            if (force) return;
            const acceptedAt = Date.now();
            backgroundAlarmTimes.set(kind, acceptedAt);
            try { sessionStorage.setItem('sclpa-alarm:' + kind, String(acceptedAt)); } catch (_) {}
        };
        const clearFailedCooldown = () => {
            if (force) return;
            backgroundAlarmTimes.delete(kind);
            try { sessionStorage.removeItem('sclpa-alarm:' + kind); } catch (_) {}
        };
        const focusPage = () => { window.focus(); };
        const desktopTitle = kind === 'all-in-one-done' ? '执业药师：全能托管完成' : '执业药师：学习异常提醒';
        const nativeNotification = () => {
            try {
                if (typeof Notification !== 'function' || Notification.permission !== 'granted') return false;
                const notice = new Notification(desktopTitle, { body: message, tag, requireInteraction: true, silent: false });
                notice.onclick = () => { focusPage(); notice.close(); };
                notice.onerror = () => {
                    clearFailedCooldown();
                    showAutomationNotice(message + '\n桌面通知未能显示，请检查浏览器和系统通知设置。');
                };
                return true;
            } catch (_) { return false; }
        };
        try {
            if (typeof GM_notification === 'function') {
                let waitTimer = null;
                try {
                    // 等脚本初始化完成后使用内部调度，避免启动阶段回退通知触及未初始化的计时器。
                    await Promise.resolve();
                    const result = await Promise.race([
                        Promise.resolve(GM_notification({ title: desktopTitle, text: message, tag,
                            silent: false, highlight: true, timeout: 0, onclick: focusPage })),
                        new Promise((_, reject) => {
                            waitTimer = scriptSetTimeout(() => reject(new Error('notification request timeout')), 5000);
                        })
                    ]);
                    if (result !== false) { markAccepted(); return true; }
                } catch (_) {
                    // 失败时尝试已授权的原生通知，不将失败写入去重记录。
                } finally {
                    if (waitTimer !== null) scriptClearTimeout(waitTimer);
                }
            }
            if (nativeNotification()) { markAccepted(); return true; }
            showAutomationNotice(message + '\n桌面通知不可用，请点击设置中的“测试桌面通知”检查权限。');
            return false;
        } finally {
            if (!force) backgroundNotificationsPending.delete(kind);
        }
    }

    function detectAutomationNoticeLevel(message, level) {
        if (level && level !== 'auto') return level;
        const text = String(message || '');
        if (/✅|已完成|已处理完毕|已保存|已复制|已导入|鉴权通过|已选择|通知功能正常|已请求发送测试通知/.test(text)) return 'success';
        if (/失败|异常|错误|超时|未通过|耗尽|不可用|无效|无法|跳过/.test(text)) return 'error';
        if (/暂停|重试|未命中|提醒|警告|受阻|冻结/.test(text)) return 'warn';
        return 'info';
    }

    function dismissAutomationNotice(expected = pendingAutomationNotice) {
        if (expected !== pendingAutomationNotice) return;
        pendingAutomationNotice = null;
        if (automationNoticeTimer !== null) scriptClearTimeout(automationNoticeTimer);
        automationNoticeTimer = null;
        document.getElementById('sclpa-automation-notice')?.remove();
    }

    function renderAutomationNotice() {
        const state = pendingAutomationNotice;
        if (!state) return;
        if (state.hideAt && state.hideAt <= Date.now()) { dismissAutomationNotice(state); return; }
        const host = getNoticeStack();
        if (!host) return;
        let notice = document.getElementById('sclpa-automation-notice');
        if (!notice) {
            notice = document.createElement('div');
            notice.id = 'sclpa-automation-notice';
            notice.setAttribute('role', 'status');
        }
        notice.className = `sclpa-notice sclpa-notice--${state.level || 'info'}`;
        host.appendChild(notice);
        positionFloatingNotices();
        notice.replaceChildren();
        const text = document.createElement('div');
        text.className = 'sclpa-notice-body';
        text.textContent = state.message;
        notice.appendChild(text);
        if (!state.hideAt) {
            const close = document.createElement('button');
            close.type = 'button';
            close.className = 'sclpa-notice-close';
            close.textContent = '我知道了';
            close.onclick = () => dismissAutomationNotice(state);
            notice.appendChild(close);
        } else if (automationNoticeTimer === null) {
            automationNoticeTimer = scriptSetTimeout(() => dismissAutomationNotice(state), Math.max(0, state.hideAt - Date.now()));
        }
    }

    function openDonatePage() {
        try { window.open(DONATE_PAGE_URL, '_blank', 'noopener,noreferrer'); } catch (_) { /* ignore */ }
    }

    function setDonateQrChannel(imgEl, fallbackEl, buttons, channel) {
        const nextChannel = channel === 'alipay' ? 'alipay' : 'wechat';
        buttons.forEach(btn => btn.classList.toggle('active', btn.dataset.channel === nextChannel));
        if (fallbackEl) fallbackEl.hidden = true;
        if (imgEl) {
            imgEl.hidden = false;
            const targetUrl = nextChannel === 'alipay' ? DONATE_ALIPAY_QR_URL : DONATE_WECHAT_QR_URL;
            if (imgEl.getAttribute('src') !== targetUrl) {
                imgEl.setAttribute('src', targetUrl);
            }
        }
    }

    function bindDonateQrFallback(imgEl, fallbackEl) {
        if (!imgEl || !fallbackEl) return;
        imgEl.addEventListener('error', () => {
            if (!imgEl.getAttribute('src')) return;
            imgEl.hidden = true;
            fallbackEl.hidden = false;
        });
        imgEl.addEventListener('load', () => {
            imgEl.hidden = false;
            fallbackEl.hidden = true;
        });
    }

    function mountDonateHelpControls(panel) {
        const toggleBtn = panel.querySelector('#sclpa-help-donate-toggle');
        const openBtn = panel.querySelector('#sclpa-help-donate-open');
        const box = panel.querySelector('#sclpa-help-donate-box');
        const img = panel.querySelector('#sclpa-help-donate-qr');
        const fallback = panel.querySelector('#sclpa-help-donate-fallback');
        const chButtons = [...panel.querySelectorAll('.sclpa-donate-ch-btn[data-donate-scope="help"]')];
        bindDonateQrFallback(img, fallback);
        chButtons.forEach(btn => {
            btn.addEventListener('click', () => setDonateQrChannel(img, fallback, chButtons, btn.dataset.channel));
        });
        if (toggleBtn && box) {
            toggleBtn.addEventListener('click', () => {
                const willShow = box.hidden;
                box.hidden = !willShow;
                toggleBtn.textContent = willShow ? '收起收款码' : '展开收款码';
                if (willShow && img && !img.getAttribute('src')) {
                    setDonateQrChannel(img, fallback, chButtons, 'wechat');
                }
            });
        }
        if (openBtn) openBtn.addEventListener('click', openDonatePage);
    }

    function ensureDonatePromptCard() {
        let card = document.getElementById('sclpa-donate-prompt-card');
        if (card) return card;
        card = document.createElement('div');
        card.id = 'sclpa-donate-prompt-card';
        card.setAttribute('role', 'dialog');
        card.setAttribute('aria-label', '支持作者');
        card.hidden = true;
        card.innerHTML = '<div class="sclpa-donate-prompt-head"><div><div class="sclpa-donate-prompt-title" id="sclpa-donate-prompt-title">任务已完成！</div><div class="sclpa-donate-prompt-sub">长期适配与维护需要不少时间精力，觉得好用的话欢迎请作者喝杯咖啡（完全自愿）。</div></div><button type="button" class="sclpa-donate-close" id="sclpa-donate-prompt-close" aria-label="关闭">×</button></div><div class="sclpa-donate-qr-box"><div class="sclpa-donate-tabs"><button type="button" class="sclpa-donate-ch-btn active" data-donate-scope="prompt" data-channel="wechat">微信赞赏（推荐）</button><button type="button" class="sclpa-donate-ch-btn" data-donate-scope="prompt" data-channel="alipay">支付宝</button></div><div class="sclpa-donate-qr-wrap"><img id="sclpa-donate-prompt-qr" class="sclpa-donate-qr-img" alt="赞赏二维码"><div id="sclpa-donate-prompt-fallback" class="sclpa-donate-qr-fallback" hidden>二维码加载失败，可点击下方「独立赞赏页」查看。</div></div></div><div class="sclpa-donate-prompt-foot"><button type="button" class="sclpa-donate-btn" id="sclpa-donate-prompt-open">独立赞赏页 ↗</button><div class="sclpa-donate-foot-right"><button type="button" class="sclpa-donate-btn" id="sclpa-donate-prompt-later">稍后再说</button><button type="button" class="sclpa-donate-link-btn" id="sclpa-donate-prompt-dismiss">不再提示</button></div></div>';
        const img = card.querySelector('#sclpa-donate-prompt-qr');
        const fallback = card.querySelector('#sclpa-donate-prompt-fallback');
        const chButtons = [...card.querySelectorAll('.sclpa-donate-ch-btn[data-donate-scope="prompt"]')];
        bindDonateQrFallback(img, fallback);
        chButtons.forEach(btn => {
            btn.addEventListener('click', () => setDonateQrChannel(img, fallback, chButtons, btn.dataset.channel));
        });
        card.querySelector('#sclpa-donate-prompt-close').addEventListener('click', () => { card.hidden = true; });
        card.querySelector('#sclpa-donate-prompt-later').addEventListener('click', () => { card.hidden = true; });
        card.querySelector('#sclpa-donate-prompt-open').addEventListener('click', openDonatePage);
        card.querySelector('#sclpa-donate-prompt-dismiss').addEventListener('click', () => {
            try { GM_setValue(DONATE_KEY_DISMISSED, true); } catch (_) { /* ignore */ }
            card.hidden = true;
        });
        if (document.body) document.body.appendChild(card);
        return card;
    }

    function maybeShowDonatePrompt(summaryText) {
        if (!document.body) return false;
        try {
            if (GM_getValue(DONATE_KEY_DISMISSED, false)) return false;
            const lastShownAt = Number(GM_getValue(DONATE_KEY_LAST_SHOWN, 0)) || 0;
            if (Date.now() - lastShownAt < DONATE_COOLDOWN_MS) return false;
            GM_setValue(DONATE_KEY_LAST_SHOWN, Date.now());
        } catch (_) {
            return false;
        }
        const card = ensureDonatePromptCard();
        const title = card.querySelector('#sclpa-donate-prompt-title');
        if (title) title.textContent = summaryText || '任务已完成！';
        const img = card.querySelector('#sclpa-donate-prompt-qr');
        const fallback = card.querySelector('#sclpa-donate-prompt-fallback');
        const chButtons = [...card.querySelectorAll('.sclpa-donate-ch-btn[data-donate-scope="prompt"]')];
        setDonateQrChannel(img, fallback, chButtons, 'wechat');
        card.hidden = false;
        return true;
    }

    function showAutomationNotice(message, { autoHideMs = 0, level = 'auto' } = {}) {
        if (automationNoticeTimer !== null) scriptClearTimeout(automationNoticeTimer);
        automationNoticeTimer = null;
        pendingAutomationNotice = {
            message,
            level: detectAutomationNoticeLevel(message, level),
            hideAt: autoHideMs > 0 ? Date.now() + autoHideMs : 0
        };
        console.info('[Script] ' + message);
        renderAutomationNotice();
    }

    function updateAllInOneButton() {
        const button = document.getElementById('nav-all-in-one-btn');
        if (!button) return;
        const phase = getAllInOnePhase();
        const text = isAllInOneMode && phase
            ? `全能托管中：${phase.label}`
            : '全能托管（按顺序完成全部）';
        const textNode = button.querySelector('.nav-btn-text');
        if (textNode) textNode.textContent = text;
    }

    function stopAllInOneMode(reason = '已停止') {
        if (!isAllInOneMode && !allInOnePhase) return;
        debugLog(`[Script] 全能托管${reason}。`);
        isAllInOneMode = false;
        allInOnePhase = '';
        allInOneTransitionPending = false;
        GM_setValue('sclpa_all_in_one_enabled', false);
        GM_setValue('sclpa_all_in_one_phase', '');
        updateAllInOneButton();
    }

    function navigateToAllInOnePhase() {
        const phase = getAllInOnePhase();
        if (!isAllInOneMode || !phase) return false;

        allInOneTransitionPending = true;
        currentNavContext = phase.context;
        GM_setValue('sclpa_nav_context', phase.context);
        if (phase.publicTarget) GM_setValue('sclpa_public_target', phase.publicTarget);
        updateAllInOneButton();
        debugLog(`[Script] 全能托管进入阶段：${phase.label}。`);
        // 公需课视频与文章共用同一 SPA 路由；同路由切换时不能等待 hashchange。
        const targetHash = new URL(phase.url).hash.toLowerCase();
        if (window.location.hash.toLowerCase() === targetHash) {
            allInOneTransitionPending = false;
            return true;
        }
        window.location.href = phase.url;
        return true;
    }

    function setRuntimeServiceActive(active, message = '') {
        isServiceActive = Boolean(active);
        if (!isServiceActive) {
            aiBatchGeneration++;
            isAiAnswerPending = false;
            isSubmittingExam = false;
            isHandlingExamResult = false;
            currentQuestionBatchText = '';
        }
        GM_setValue('sclpa_service_active', isServiceActive);
        if (!isServiceActive) disposeVideoSpeedEngine?.();
        runtimeKeepAwake.sync();
        const button = document.getElementById('service-toggle-btn');
        if (button) { button.textContent = isServiceActive ? '⏸️ 暂停服务' : '▶️ 启动服务'; button.className = 'panel-btn ' + (isServiceActive ? 'service-btn-active' : 'service-btn-paused'); }
        const dot = document.getElementById('status-dot');
        if (dot) dot.className = 'status-dot ' + (isServiceActive ? 'active' : 'paused');
        const status = document.getElementById('status-text');
        if (status) status.textContent = message || (isServiceActive ? '服务运行中' : '服务已暂停');
        if (isServiceActive) initializeEnhancedVideoSpeedEngine();
        renderPanelStatus();
    }

    function startAllInOneMode() {
        setRuntimeServiceActive(true);
        isAllInOneMode = true;
        allInOnePhase = ALL_IN_ONE_PHASES[0].id;
        allInOneTransitionPending = false;
        publicCourseTraversalTarget = '';
        exhaustedPublicCourseCategories.clear();
        examSummaryNotified = false;
        GM_setValue('sclpa_all_in_one_enabled', true);
        GM_setValue('sclpa_all_in_one_phase', allInOnePhase);
        navigateToAllInOnePhase();
    }

    /**
     * 仅当当前阶段正是 expectedPhase 时前进，避免列表尚在加载时误切换。
     */
    function advanceAllInOnePhaseIfExpected(expectedPhase) {
        if (!isAllInOneMode || allInOnePhase !== expectedPhase || allInOneTransitionPending) return false;

        const currentIndex = ALL_IN_ONE_PHASES.findIndex(phase => phase.id === expectedPhase);
        const nextPhase = ALL_IN_ONE_PHASES[currentIndex + 1];
        if (!nextPhase) {
            stopAllInOneMode('所有阶段已完成');
            setRuntimeServiceActive(false, '全部任务已处理，请核对学习进度和考试结果');
            const failures = failedExamSummary.length;
            showAutomationNotice(failures ? '全能托管已处理完毕，但仍有 ' + failures + ' 场考试未通过，请核对平台记录并重新处理。' : '✅ 全能托管已处理完毕，请核对平台的学习进度和考试结果。');
            notifyBackgroundException(failures ? 'exam-failed' : 'all-in-one-done');
            failedExamSummary = [];
            maybeShowDonatePrompt('全能托管已处理完毕！');
            return true;
        }

        allInOnePhase = nextPhase.id;
        GM_setValue('sclpa_all_in_one_phase', allInOnePhase);
        publicCourseTraversalTarget = '';
        exhaustedPublicCourseCategories.clear();
        debugLog(`[Script] 全能托管：${expectedPhase} 无待处理内容，切换到 ${nextPhase.label}。`);
        return navigateToAllInOnePhase();
    }

    function handleAllInOneExamPhaseExhausted() {
        if (allInOnePhase === 'specialized-exam') {
            return advanceAllInOnePhaseIfExpected('specialized-exam');
        }
        if (allInOnePhase === 'public-exam') {
            return advanceAllInOnePhaseIfExpected('public-exam');
        }
        return false;
    }

    // ===================================================================================
    // --- UI面板管理 (UI Panel Management) ---
    // ===================================================================================


    function getPanelTaskLabel() {
        const phase = isAllInOneMode && getAllInOnePhase();
        if (phase) return phase.label;
        const hash = window.location.hash.toLowerCase();
        for (const [route, label] of [['/openonlineexam','公需考试'],['/onlineexam','专业考试'],['/examination','考试答题'],['/imageandtext','公需文章'],['/majorplayerpage','专业视频'],['/openplayer','公需视频'],['/publicdemand','公需课程'],['/specialized','专业课程']]) if (hash.includes(route)) return label;
        return '等待学习页面';
    }

    function renderPanelStatus() {
        const task = getPanelTaskLabel();
        const mini = document.getElementById('compact-runtime-state');
        if (mini) mini.textContent = (isServiceActive ? '运行中 · ' : '已暂停 · ') + task;
        const summary = document.getElementById('current-task-summary');
        if (summary) summary.textContent = (isAllInOneMode ? '全能托管 · ' : '当前页面 · ') + task;
        const toggle = document.getElementById('compact-service-btn');
        if (toggle) { toggle.textContent = isServiceActive ? '暂停' : '启动'; toggle.setAttribute('aria-label', isServiceActive ? '暂停服务' : '启动服务'); }
    }

    function getNoticeStack() {
        let stack = document.getElementById('sclpa-message-stack');
        if (!stack && document.body) { stack = document.createElement('div'); stack.id = 'sclpa-message-stack'; stack.setAttribute('aria-label','助手提醒'); document.body.append(stack); }
        return stack;
    }

    function positionFloatingNotices() {
        const stack = document.getElementById('sclpa-message-stack'), panel = document.getElementById('mode-switcher-panel');
        if (!stack || !panel) return;
        const rect = panel.getBoundingClientRect();
        stack.style.right = rect.left >= 354 ? Math.max(12, innerWidth - rect.left + 10) + 'px' : '12px';
        stack.style.bottom = rect.left >= 354 ? '12px' : Math.max(12, Math.min(innerHeight - rect.top + 10, innerHeight - 190)) + 'px';
    }

    function clampFloatingPanel(panel) {
        if (!panel?.isConnected) return;
        const rect = panel.getBoundingClientRect(), x = Math.max(8, Math.min(rect.left, innerWidth - rect.width - 8)), y = Math.max(8, Math.min(rect.top, innerHeight - rect.height - 8));
        if (panel.style.left || panel.style.top || Math.abs(x - rect.left) > 1 || Math.abs(y - rect.top) > 1) {
            panel.style.left = x + 'px'; panel.style.top = y + 'px'; panel.style.right = 'auto'; panel.style.bottom = 'auto';
        }
    }

    function setPanelCollapsed(panel, collapsed, remember = true) {
        panel.classList.toggle('collapsed', collapsed);
        const toggle = panel.querySelector('#mode-switcher-toggle-collapse');
        if (toggle) { toggle.textContent = collapsed ? '展开' : '收起'; toggle.setAttribute('aria-label', collapsed ? '展开面板' : '折叠面板'); toggle.setAttribute('aria-expanded', String(!collapsed)); }
        if (remember) GM_setValue('sclpa_panel_collapsed', collapsed);
        clampFloatingPanel(panel); renderPanelStatus(); positionFloatingNotices();
    }

    function buildSafeDiagnostics() {
        const locks = window.__sclpaRuntimeKeepAwake || {}, scheduler = window.__sclpaBackgroundScheduler || {};
        const aiCfg = resolveAiConfig();
        // Explicit allowlist only: never include keys, custom URLs, titles, account DOM, errors, or URLs.
        return JSON.stringify({
            version: window.__sclpaScriptInstance.version,
            service: isServiceActive ? 'running' : 'paused',
            panel: document.getElementById('mode-switcher-panel')?.classList.contains('collapsed') ? 'collapsed' : 'expanded',
            task: getPanelTaskLabel(),
            speed: currentPlaybackRate,
            retries: normalizeExamRetryLimit(GM_getValue('sclpa_exam_max_retries', 3)),
            answerChannel: getAnswerChannelMode(),
            aiProvider: aiCfg.provider,
            aiFormat: aiCfg.format,
            retrySearch: String(GM_getValue('sclpa_ai_retry_search', 'local_free') || 'local_free'),
            blockPageBlur: GM_getValue('sclpa_block_page_blur', false) === true,
            scheduler: { mode: scheduler.mode, pending: scheduler.pending },
            keepAwake: { running: Boolean(locks.running), webLock: locks.webLock, screenLock: locks.screenLock }
        }, null, 2);
    }

    function backgroundSetupGuide() {
        return '<p>后台学习前，请先把实际学习站点加入浏览器的始终保持活动列表。脚本的后台锁不能保证阻止冻结；页面被冻结后，视频、文章计时、切课与答题都可能暂停。</p>' +
            '<section class="sclpa-release-card"><h3>1. Edge：关闭本站的睡眠与节能限制</h3><p>设置 → 系统和性能 → 性能 → 始终保持这些站点处于活动状态 → 添加站点。旧版名称可能为“从不将这些站点置于睡眠状态”。</p><p>添加学习站点：<code>https://zyys.ihehang.com</code>。若其他学习页使用不同域名，也需添加对应站点。</p><p><a href="https://support.microsoft.com/en-us/edge/learn-about-performance-features-in-microsoft-edge" target="_blank" rel="noopener noreferrer">Edge 官方设置说明</a></p></section>' +
            '<section class="sclpa-release-card"><h3>2. Chrome：添加性能设置例外</h3><p>设置 → 性能 → 始终保持这些网站处于活动状态 → 添加 <code>https://zyys.ihehang.com</code>。</p><p>其他浏览器请查找标签页休眠、内存节省或节能设置，将学习站点加入例外。脚本无法替你修改这些设置。</p><p><a href="https://support.google.com/chrome/answer/12929150?hl=zh-Hans" target="_blank" rel="noopener noreferrer">Chrome 官方设置说明</a></p></section>' +
            '<section class="sclpa-release-card"><h3>3. 切到后台前检查</h3><p>电脑保持唤醒，避免系统睡眠或合盖休眠；保留学习页与浏览器开启。确认服务正在运行，先观察平台进度正常增加，再切到后台。</p><p>这些设置能减少自动冻结，但无法保证所有情况下持续运行。出现冻结提醒时返回学习页，检查播放与平台进度；冻结期间不会补算文章阅读时长。以后可在“帮助 → 后台使用前：防冻结设置”重看本指引。</p></section>';
    }

    function showReleaseNotes(options = {}) {
        const backgroundSetup = options.backgroundSetup === true;
        document.getElementById('sclpa-release-dialog')?.remove();
        const previous = document.activeElement, dialog = document.createElement('dialog'); dialog.id = 'sclpa-release-dialog'; dialog.setAttribute('aria-labelledby','sclpa-release-title');
        const heading = document.createElement('h2'); heading.id = 'sclpa-release-title'; heading.tabIndex = -1; heading.autofocus = true; heading.textContent = backgroundSetup ? '后台学习前，请先完成防冻结设置' : '新功能与更新';
        const intro = document.createElement('p'); intro.textContent = backgroundSetup ? '首次使用提醒 · 请阅读后点击“我知道了”' : '当前版本 ' + window.__sclpaScriptInstance.version + ' · 1.4.1 正式版主要改进'; const header=document.createElement('header');header.className='sclpa-release-header';header.append(heading,intro);const body=document.createElement('div');body.className='sclpa-release-body';dialog.append(header,body);
        const notes = [
            ['统一轻量生产力界面与语义通知','采用 Ant Design / Apple HIG 风格统一主面板、AI 助手、题库与弹窗视觉；通知卡片按状态分级着色并平滑入场，全能托管完成触发桌面通知。'],
            ['本地题库：错答持久化与跨场去重','本地题库按标准题干+选项去重并持久化错答（wrongAnswers），刷新或跨场次不再重踩旧坑；保持逐题确认严格性，避免总分及格误标错题。'],
            ['AI 直连答题与异常自动跳过','考试答题改用直连请求（不依赖手动面板 DOM），连续 3 次异常/无效答案自动跳过当前试卷并继续下一场，批末汇总列出跳过原因。'],
            ['多 AI 服务商与答题通道分流','支持 DeepSeek、OpenAI、Gemini、硅基流动、火山方舟、Anthropic 及自定义 OpenAI 兼容接口；支持「题库 + AI / 仅 AI / 仅题库」三种答题通道。'],
            ['错题重试联网检索增强','错题复核或重试时可自动触发联网检索（默认免费检索），为 AI 纠错提供外部参考依据。'],
            ['可选切屏/失焦监听拦截','可在“设置 → 后台与提醒”开启拦截页面的切屏/失焦监听，减少部分播放器暂停（默认关闭，刷新生效）。'],
            ['严格 CSP 兼容与隐私诊断','隔离标签内容类名，移除全部内联样式属性；支持 Markdown 清理与单题裸答案匹配；脱敏诊断不含任何 Key 或题目正文。']
        ];
        if (backgroundSetup) body.innerHTML = backgroundSetupGuide();
        else notes.forEach(([title,content])=>{const card=document.createElement('section');card.className='sclpa-release-card';const label=document.createElement('h3'),text=document.createElement('p');label.textContent=title;text.textContent=content;card.append(label,text);body.append(card);});
        const close = document.createElement('button');close.type='button';close.textContent='我知道了';close.onclick=()=>{if(backgroundSetup)GM_setValue('sclpa_background_setup_ack',1);dialog.close();};const footer=document.createElement('footer');footer.className='sclpa-release-footer';footer.append(close);dialog.append(footer);
        dialog.addEventListener('close',()=>{dialog.remove();if(previous?.isConnected)previous.focus({preventScroll:true});if(backgroundSetup)showFeatureAnnouncement();},{once:true});
        if(backgroundSetup)dialog.addEventListener('cancel',event=>event.preventDefault());
        dialog.addEventListener('click',event=>{if(backgroundSetup || event.target!==dialog)return;const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();});
        const topClose=document.createElement('button');topClose.type='button';topClose.textContent='×';topClose.className='sclpa-release-top-close';topClose.setAttribute('aria-label','关闭更新说明');topClose.onclick=()=>dialog.close();if(!backgroundSetup)header.prepend(topClose);
        document.body.append(dialog);dialog.showModal();heading.focus({preventScroll:true});body.scrollTop=0;
    }

    function showFeatureAnnouncement() {
        const version = window.__sclpaScriptInstance.version;
        if (GM_getValue('sclpa_features_prompt_version','') === version || document.getElementById('sclpa-release-notice')) return;
        if (!document.body || document.getElementById('sclpa-release-dialog')) return;
        const notice=document.createElement('div');notice.id='sclpa-release-notice';notice.setAttribute('role','status');
        const title=document.createElement('strong'),text=document.createElement('span'),view=document.createElement('button'),dismiss=document.createElement('button');
        title.textContent='助手已更新 · '+version;text.textContent='看看 1.4.1 正式版的新功能和使用方式。';view.type=dismiss.type='button';view.textContent='查看新功能';dismiss.textContent='稍后';
        const acknowledge=()=>{GM_setValue('sclpa_features_prompt_version',version);notice.remove();};
        view.onclick=()=>{acknowledge();showReleaseNotes();};dismiss.onclick=acknowledge;notice.append(title,text,document.createElement('br'),view,dismiss);document.body.append(notice);
    }

    function mountPanelExperience(panel) {
        const background=panel.querySelector('#sclpa-background-settings'), bank=panel.querySelector('#sqb-record-toggle')?.closest('.panel-section');
        if (background && bank) background.before(bank);
        setPanelCollapsed(panel,GM_getValue('sclpa_panel_collapsed',false)===true,false);
        const saved=GM_getValue('sclpa_panel_position',null);
        if(saved && Number.isFinite(saved.x) && Number.isFinite(saved.y) && Math.abs(saved.x)<100000 && Math.abs(saved.y)<100000){panel.style.left=saved.x+'px';panel.style.top=saved.y+'px';panel.style.right='auto';panel.style.bottom='auto';clampFloatingPanel(panel);}
        panel.querySelector('#compact-service-btn').onclick=()=>panel.querySelector('#service-toggle-btn').click();
        panel.querySelector('#panel-reset-position').onclick=()=>{panel.style.left='';panel.style.top='';panel.style.right='';panel.style.bottom='';GM_setValue('sclpa_panel_position',null);positionFloatingNotices();};
        panel.querySelector('#open-ai-helper-btn').onclick=()=>{createManualAiHelper();clampFloatingPanel(document.getElementById('ai-helper-panel'));};
        panel.querySelector('#show-release-notes-btn').onclick=showReleaseNotes;
        panel.querySelector('#copy-diagnostics-btn').onclick=async()=>{try{await navigator.clipboard.writeText(buildSafeDiagnostics());showAutomationNotice('已复制脱敏诊断，可粘贴到反馈中。',{autoHideMs:5000});}catch(_){showAutomationNotice('无法访问剪贴板，请检查浏览器权限后重试。');}};
        const tabs=[...panel.querySelectorAll('.tab-btn')];tabs.forEach((tab,index)=>tab.addEventListener('keydown',event=>{let target;if(event.key==='ArrowRight')target=(index+1)%tabs.length;else if(event.key==='ArrowLeft')target=(index+tabs.length-1)%tabs.length;else if(event.key==='Home')target=0;else if(event.key==='End')target=tabs.length-1;else return;event.preventDefault();tabs[target].click();tabs[target].focus();}));
        window.addEventListener('resize',()=>{document.querySelectorAll('#mode-switcher-panel,#ai-helper-panel').forEach(clampFloatingPanel);positionFloatingNotices();});
        document.addEventListener('pointerdown',event=>{const active=event.target.closest?.('#mode-switcher-panel,#ai-helper-panel');if(!active)return;document.querySelectorAll('#mode-switcher-panel,#ai-helper-panel').forEach(node=>{node.style.zIndex=node===active?'2147483601':'2147483600';});},{passive:true});
        renderPanelStatus();
        if(GM_getValue('sclpa_background_setup_ack',0)!==1)showReleaseNotes({backgroundSetup:true});
        else showFeatureAnnouncement();
    }

    /**
     * Create the modern script control panel with tabs
     */
    function createModeSwitcherPanel() {
        if (isModePanelCreated) {
            debugLog('[Script] Mode switcher panel already created, skipping.');
            return;
        }
        isModePanelCreated = true;
        debugLog('[Script] Attempting to create Modern Mode Switcher Panel...');

        try {
            installUiStyle(`
#mode-switcher-panel{--ink:#0f172a;--muted:#64748b;--line:#e5e9f0;--surface:#ffffff;--canvas:#f5f7fa;--accent:#1677ff;--accent-hover:#0958d9;--accent-soft:#e6f4ff;--success:#10b981;--warn:#f59e0b;--danger:#ef4444;position:fixed;right:16px;bottom:16px;width:480px;height:560px;max-width:calc(100vw - 24px);max-height:calc(100dvh - 24px);display:flex;flex-direction:column;background:var(--canvas);color:var(--ink);border:1px solid rgba(15,23,42,.09);border-radius:16px;box-shadow:0 16px 48px rgba(15,23,42,.16),0 2px 8px rgba(15,23,42,.06);z-index:2147483600;font:13px/1.55 -apple-system,BlinkMacSystemFont,'SF Pro Text','PingFang SC','Segoe UI Variable','Microsoft YaHei',sans-serif;overflow:hidden;box-sizing:border-box}
#mode-switcher-panel #ai-model-custom-input{margin-top:6px}#mode-switcher-panel .sclpa-toggle-label{display:flex;align-items:center;gap:8px;font-weight:500;cursor:pointer}#mode-switcher-panel .sclpa-notification-test{margin-top:10px}#ai-helper-panel [hidden]{display:none!important}#ai-helper-panel .sclpa-ai-placeholder{color:#94a3b8}#ai-helper-panel .sclpa-ai-error{color:#dc2626}
#mode-switcher-panel *{box-sizing:border-box}#mode-switcher-panel button,#mode-switcher-panel input,#mode-switcher-panel select{font:inherit}#mode-switcher-panel button{cursor:pointer}#mode-switcher-panel button:focus-visible,#mode-switcher-panel input:focus-visible,#mode-switcher-panel select:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
#mode-switcher-header{display:flex;align-items:center;gap:8px;padding:13px 16px;background:rgba(255,255,255,.92);backdrop-filter:blur(12px);cursor:move;touch-action:none;flex:none;border-bottom:1px solid var(--line)}#mode-switcher-header .sclpa-brand{flex:1;min-width:0}#mode-switcher-header h3{margin:0;font-size:15px;font-weight:600;letter-spacing:-.01em;color:var(--ink)}#mode-switcher-header small{display:inline-block;margin-top:2px;color:var(--muted);font-size:11px}#mode-switcher-header button{border:1px solid var(--line);border-radius:8px;background:#f8fafc;color:var(--ink);min-width:44px;height:36px;padding:0 10px;flex:none;white-space:nowrap;font-size:12px;font-weight:500;transition:all .15s ease}#mode-switcher-header button:hover{background:#eef2f6;border-color:#cbd5e1}
#mode-switcher-panel #compact-runtime-state{display:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:11px;color:var(--accent);font-weight:500}#mode-switcher-panel #compact-service-btn{display:none}#mode-switcher-tabs{display:flex;gap:4px;padding:5px;margin:10px 14px 2px;background:#e9eef4;border-radius:10px;flex:none}#mode-switcher-panel .tab-btn{flex:1;border:0;border-radius:7px;padding:7px 8px;background:transparent;color:var(--muted);font-weight:600;font-size:12px;transition:all .15s ease}#mode-switcher-panel .tab-btn:hover{color:var(--ink)}#mode-switcher-panel .tab-btn.active{color:var(--accent);background:var(--surface);box-shadow:0 1px 3px rgba(15,23,42,.08)}
#mode-switcher-content{flex:1;overflow:auto;overscroll-behavior:contain;min-height:0;padding:12px 14px 14px;scrollbar-width:thin}#mode-switcher-panel .sclpa-tab-pane{display:block}#mode-switcher-panel .sclpa-tab-pane[hidden]{display:none!important}#mode-switcher-panel .panel-section{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:14px;margin:0 0 10px;box-shadow:0 1px 2px rgba(15,23,42,.03)}#mode-switcher-panel .section-title{font-size:13px;font-weight:600;color:var(--ink);margin:0 0 10px}#mode-switcher-panel .sclpa-hint{color:var(--muted);font-size:11px;margin:7px 0 0;line-height:1.5}#mode-switcher-panel .status-indicator{display:flex;align-items:center;gap:8px;margin-bottom:12px;font-weight:600;font-size:13px}#mode-switcher-panel .status-dot{width:8px;height:8px;border-radius:50%;background:#94a3b8;flex:none}#mode-switcher-panel .status-dot.active{background:var(--success);box-shadow:0 0 0 3px rgba(16,185,129,.18)}#mode-switcher-panel .status-dot.paused{background:var(--warn);box-shadow:0 0 0 3px rgba(245,158,11,.18)}#mode-switcher-panel .panel-btn{display:block;width:100%;border:0;border-radius:8px;padding:9px 14px;min-height:36px;font-weight:600;background:var(--accent);color:#fff;transition:all .15s ease}#mode-switcher-panel .panel-btn:hover{background:var(--accent-hover)}#mode-switcher-panel .service-btn-active{background:#f1f5f9;color:#334155;border:1px solid var(--line)}#mode-switcher-panel .service-btn-active:hover{background:#e2e8f0}#mode-switcher-panel .service-btn-paused{background:var(--accent);color:#fff}
#mode-switcher-panel .nav-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}#mode-switcher-panel .nav-btn{width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;text-align:left;border:1px solid var(--line);background:var(--surface);color:var(--ink);border-radius:9px;padding:10px 12px;min-height:40px;font-weight:500;transition:all .15s ease}#mode-switcher-panel .nav-btn:hover{border-color:#93c5fd;background:#f8fbff;color:var(--accent-hover)}#mode-switcher-panel .nav-btn-arrow{color:#94a3b8;font-size:12px}#mode-switcher-panel #nav-all-in-one-btn{background:linear-gradient(135deg,#1677ff 0%,#0958d9 100%);color:#fff;border:0;font-weight:600;box-shadow:0 2px 8px rgba(22,119,255,.26)}#mode-switcher-panel #nav-all-in-one-btn:hover{filter:brightness(1.05)}#mode-switcher-panel #nav-all-in-one-btn .nav-btn-arrow{color:rgba(255,255,255,.85)}#mode-switcher-panel .setting-row{margin:10px 0}#mode-switcher-panel .setting-row label{display:block;font-weight:600;font-size:12px;color:#334155;margin:0 0 6px}#mode-switcher-panel .speed-slider-container{display:flex;gap:10px;align-items:center}#mode-switcher-panel #speed-slider{flex:1;min-width:0;accent-color:var(--accent)}#mode-switcher-panel #speed-display{font-weight:700;font-variant-numeric:tabular-nums;min-width:42px;color:var(--accent)}#mode-switcher-panel .api-key-input{width:100%;min-width:0;border:1px solid #d5dce6;border-radius:8px;background:#fff;color:var(--ink);padding:8px 10px;min-height:36px;box-sizing:border-box;transition:border-color .15s ease,box-shadow .15s ease}#mode-switcher-panel .api-key-input:focus{outline:none;border-color:var(--accent);box-shadow:0 0 0 3px rgba(22,119,255,.14)}#mode-switcher-panel .api-key-status{padding:9px 11px;margin-top:8px;font-size:11px;border-radius:8px;overflow-wrap:anywhere}#mode-switcher-panel .api-key-status.configured{background:#ecfdf5;color:#065f46;border:1px solid #a7f3d0}#mode-switcher-panel .api-key-status.not-configured{background:#fffbeb;color:#92400e;border:1px solid #fde68a}#mode-switcher-panel .sqb-meta{font-size:11px;color:var(--muted)}#mode-switcher-panel .sqb-actions button,#mode-switcher-panel .sclpa-small-btn{border:1px solid var(--line);background:#fff;color:var(--accent);border-radius:8px;padding:6px 11px;font-weight:500;transition:all .15s ease}#mode-switcher-panel .sqb-actions button:hover,#mode-switcher-panel .sclpa-small-btn:hover{background:var(--accent-soft);border-color:#93c5fd}
#mode-switcher-panel .sclpa-guide{border:1px solid var(--line);border-radius:10px;background:var(--surface);margin-bottom:8px;padding:0 12px}#mode-switcher-panel .sclpa-guide summary{font-weight:600;padding:11px 0;cursor:pointer;color:var(--ink)}#mode-switcher-panel .sclpa-guide p,#mode-switcher-panel .sclpa-guide li{color:#475569;margin:7px 0}#mode-switcher-panel .sclpa-guide ol,#mode-switcher-panel .sclpa-guide ul{padding-left:20px;margin:0 0 12px}#mode-switcher-panel a{color:var(--accent)}#mode-switcher-panel .sclpa-help-actions{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px}#mode-switcher-panel .sclpa-footer{padding:8px 14px;background:#eef2f6;border-top:1px solid var(--line);font-size:11px;color:var(--muted);flex:none}
#mode-switcher-panel.collapsed{width:320px;height:72px}#mode-switcher-panel.collapsed #panel-reset-position{display:none}#mode-switcher-panel.collapsed #mode-switcher-tabs,#mode-switcher-panel.collapsed #mode-switcher-content,#mode-switcher-panel.collapsed .sclpa-footer,#mode-switcher-panel.collapsed .sclpa-brand small{display:none}#mode-switcher-panel.collapsed #compact-runtime-state{display:block}#mode-switcher-panel.collapsed #compact-service-btn{display:block;width:auto;font-size:12px}#mode-switcher-panel.collapsed #mode-switcher-header h3{font-size:13px}#mode-switcher-panel.collapsed #mode-switcher-header{border:0;padding:10px 12px;height:100%}
@keyframes sclpaToastIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}
#sclpa-message-stack{position:fixed;right:12px;bottom:12px;z-index:2147483645;width:min(340px,calc(100vw - 24px));display:flex;flex-direction:column;gap:8px;max-height:min(65vh,480px);overflow:auto;pointer-events:none;font:13px/1.55 -apple-system,BlinkMacSystemFont,'SF Pro Text','PingFang SC','Segoe UI Variable','Microsoft YaHei',sans-serif;color:#0f172a}#sclpa-message-stack>div{pointer-events:auto;background:#ffffff;border:1px solid rgba(15,23,42,.08);border-left:4px solid #1677ff;border-radius:12px;box-shadow:0 12px 32px rgba(15,23,42,.14),0 2px 6px rgba(15,23,42,.05);padding:12px 14px;white-space:pre-wrap;overflow-wrap:anywhere;animation:sclpaToastIn .18s ease-out}#sclpa-message-stack>div.sclpa-notice--success{border-left-color:#10b981}#sclpa-message-stack>div.sclpa-notice--warn{border-left-color:#f59e0b}#sclpa-message-stack>div.sclpa-notice--error{border-left-color:#ef4444}#sclpa-message-stack>div.sclpa-notice--info{border-left-color:#1677ff}#sclpa-message-stack .sclpa-notice-body{color:#1e293b}#sclpa-message-stack button,#sclpa-message-stack .sclpa-notice-close{font:inherit;font-size:12px;font-weight:500;border:1px solid #dbe3ee;background:#f8fafc;color:#1677ff;border-radius:7px;padding:5px 12px;cursor:pointer;margin:10px 6px 0 0;transition:all .15s ease}#sclpa-message-stack button:hover,#sclpa-message-stack .sclpa-notice-close:hover{background:#e6f4ff;border-color:#93c5fd}#sclpa-message-stack strong{display:block;font-size:14px}
#sclpa-release-notice{position:fixed!important;inset:auto 16px 16px auto!important;margin:0!important;width:336px;max-width:calc(100vw - 32px);max-height:calc(100dvh - 32px);overflow:auto;z-index:2147483646;box-sizing:border-box;background:#fff;color:#0f172a;border:1px solid rgba(15,23,42,.08);border-left:4px solid #1677ff;border-radius:12px;padding:16px;box-shadow:0 12px 36px rgba(15,23,42,.18);font:13px/1.6 -apple-system,BlinkMacSystemFont,'SF Pro Text','PingFang SC','Segoe UI Variable','Microsoft YaHei',sans-serif}#sclpa-release-notice strong{display:block;margin:0 0 5px;font-size:15px}#sclpa-release-notice button{font:inherit;border:1px solid #dbe3ee;border-radius:8px;background:#f8fafc;color:#1677ff;font-weight:500;padding:7px 12px;margin:12px 8px 0 0;cursor:pointer}#sclpa-release-notice button:first-of-type{background:#1677ff;border-color:#1677ff;color:#fff}
#sclpa-release-dialog{position:fixed!important;inset:0!important;margin:auto!important;width:640px!important;max-width:calc(100vw - 32px)!important;height:620px!important;max-height:calc(100dvh - 32px)!important;padding:0!important;box-sizing:border-box;overflow:hidden;background:#f5f7fa;border:1px solid rgba(15,23,42,.08);border-radius:16px;box-shadow:0 24px 80px rgba(15,23,42,.26);color:#0f172a;font:14px/1.65 -apple-system,BlinkMacSystemFont,'SF Pro Text','PingFang SC','Segoe UI Variable','Microsoft YaHei',sans-serif}#sclpa-release-dialog[open]{display:flex!important;flex-direction:column}#sclpa-release-dialog *{box-sizing:border-box}#sclpa-release-dialog::backdrop{background:rgba(15,23,42,.48);backdrop-filter:blur(4px)}#sclpa-release-dialog .sclpa-release-header{flex:none;padding:18px 22px;background:#fff;border-bottom:1px solid #e5e9f0}#sclpa-release-dialog .sclpa-release-body{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:8px 22px}#sclpa-release-dialog .sclpa-release-footer{flex:none;padding:12px 22px;background:#fff;text-align:right;border-top:1px solid #e5e9f0}#sclpa-release-dialog h2{margin:0 0 4px;font-size:19px;font-weight:600}#sclpa-release-dialog h3{margin:0 0 6px;font-size:14px;font-weight:600;color:#1677ff}#sclpa-release-dialog .sclpa-release-card{background:#fff;border:1px solid #e5e9f0;border-radius:12px;padding:14px;margin:10px 0}#sclpa-release-dialog p{margin:5px 0;color:#334155}#sclpa-release-dialog button{border:0;border-radius:8px;background:#1677ff;color:#fff;padding:8px 18px;font:inherit;font-weight:500;cursor:pointer}#sclpa-release-dialog .sclpa-release-top-close{float:right;padding:0 10px;background:transparent;color:#64748b;font-size:22px}

#ai-helper-panel{max-height:calc(100dvh - 24px);overflow:auto}#ai-helper-header{touch-action:none}@media(max-width:480px){#mode-switcher-panel{right:12px;bottom:12px}#mode-switcher-content{padding:10px}#mode-switcher-panel .panel-section{padding:11px}#mode-switcher-header{gap:6px;padding:11px 12px}#mode-switcher-header h3{font-size:14px}#mode-switcher-header small{display:none}#mode-switcher-header button{padding:0 8px}}

#mode-switcher-panel .sclpa-donate-actions{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}
#mode-switcher-panel .sclpa-donate-qr-box,#sclpa-donate-prompt-card .sclpa-donate-qr-box{margin:8px 0;padding:10px;border:1px solid #dbe3ee;border-radius:10px;background:#f8fafc;display:flex;flex-direction:column;align-items:center;gap:8px}
#mode-switcher-panel .sclpa-donate-qr-box[hidden],#sclpa-donate-prompt-card[hidden],#sclpa-donate-prompt-card [hidden],#mode-switcher-panel .sclpa-donate-qr-fallback[hidden]{display:none!important}
.sclpa-donate-tabs{display:flex;width:100%;gap:4px;padding:3px;border-radius:8px;background:#e9eef4;border:1px solid #dbe3ee}
.sclpa-donate-ch-btn{flex:1;border:0;background:transparent;color:#475569;font:600 12px/1.4 -apple-system,BlinkMacSystemFont,'PingFang SC','Segoe UI','Microsoft YaHei',sans-serif;padding:5px 8px;border-radius:6px;cursor:pointer}
.sclpa-donate-ch-btn.active{background:#fff;color:#1677ff;box-shadow:0 1px 2px rgba(15,23,42,.1)}
.sclpa-donate-qr-wrap{width:172px;height:172px;background:#fff;border:1px solid #dbe3ee;border-radius:8px;padding:6px;display:flex;align-items:center;justify-content:center;overflow:hidden;box-sizing:border-box}
.sclpa-donate-qr-img{width:100%;height:100%;object-fit:contain;display:block;border-radius:4px}
.sclpa-donate-qr-fallback{font-size:11px;color:#64748b;text-align:center;line-height:1.5;padding:6px}
#sclpa-donate-prompt-card{position:fixed;left:18px;bottom:18px;z-index:2147483644;width:min(308px,calc(100vw - 24px));background:#fff;color:#0f172a;border:1px solid rgba(15,23,42,.1);border-radius:12px;padding:13px 14px 12px;box-shadow:0 14px 38px rgba(15,23,42,.18);display:flex;flex-direction:column;gap:8px;font:13px/1.5 -apple-system,BlinkMacSystemFont,'PingFang SC','Segoe UI','Microsoft YaHei',sans-serif;box-sizing:border-box}
#sclpa-donate-prompt-card *{box-sizing:border-box}
.sclpa-donate-prompt-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}
.sclpa-donate-prompt-title{font-size:13.5px;font-weight:700;color:#0f172a;line-height:1.35}
.sclpa-donate-prompt-sub{font-size:11.5px;color:#475569;line-height:1.45;margin-top:2px}
.sclpa-donate-close{border:0;background:transparent;color:#64748b;font-size:18px;line-height:1;padding:0 2px;cursor:pointer}
.sclpa-donate-close:hover{color:#0f172a}
.sclpa-donate-prompt-foot{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
.sclpa-donate-foot-right{display:flex;align-items:center;gap:4px}
.sclpa-donate-btn{border:1px solid #dbe3ee;background:#f8fafc;color:#1677ff;border-radius:7px;padding:5px 9px;font:inherit;font-size:11.5px;cursor:pointer}
.sclpa-donate-btn:hover{background:#e6f4ff}
.sclpa-donate-link-btn{border:0;background:transparent;color:#64748b;font:inherit;font-size:11px;padding:4px;cursor:pointer;text-decoration:underline;text-underline-offset:2px}
.sclpa-donate-link-btn:hover{color:#0f172a}
@media(prefers-reduced-motion:reduce){#mode-switcher-panel *,#sclpa-message-stack *{animation:none!important;transition:none!important}}
`);

            const panel = document.createElement('div');
            panel.id = 'mode-switcher-panel';
            panel.innerHTML = `
<div id="mode-switcher-header"><div class="sclpa-brand"><h3>执业药师助手</h3><small>v1.4.1 · 继续教育学习工具</small><span id="compact-runtime-state" role="status"></span></div><button type="button" id="compact-service-btn" aria-label="暂停服务">暂停</button><button type="button" id="panel-reset-position" aria-label="恢复面板位置" title="恢复右下角位置">恢复位置</button><button type="button" id="mode-switcher-toggle-collapse" aria-label="折叠面板" aria-expanded="true" aria-controls="mode-switcher-content">收起</button></div>
<div id="mode-switcher-tabs" role="tablist" aria-label="助手功能"><button type="button" class="tab-btn active" data-tab="control" role="tab" aria-selected="true" aria-controls="tab-control">学习</button><button type="button" class="tab-btn" data-tab="settings" tabindex="-1" role="tab" aria-selected="false" aria-controls="tab-settings">设置</button><button type="button" class="tab-btn" data-tab="tutorial" tabindex="-1" role="tab" aria-selected="false" aria-controls="tab-tutorial">帮助</button></div>
<div id="mode-switcher-content">
<div class="sclpa-tab-pane" id="tab-control" role="tabpanel">
 <div class="panel-section"><div class="status-indicator"><span class="status-dot" id="status-dot"></span><span id="status-text" role="status">服务运行中</span></div><button type="button" id="service-toggle-btn" class="panel-btn"></button><p class="sclpa-hint" id="current-task-summary">等待学习页面</p></div>
 <div class="panel-section"><div class="section-title">按顺序处理全部任务</div><button type="button" id="nav-all-in-one-btn" class="nav-btn"><span class="nav-btn-text">全能托管</span><span class="nav-btn-arrow">→</span></button><p class="sclpa-hint">专业视频 → 公需视频 → 公需文章 → 两类考试。完成后自动停止，请核对平台记录。</p></div>
 <div class="panel-section"><div class="section-title">只处理一个板块</div><div class="nav-grid"><button type="button" id="nav-specialized-btn" class="nav-btn"><span class="nav-btn-text">专业视频</span><span class="nav-btn-arrow">→</span></button><button type="button" id="nav-public-video-btn" class="nav-btn"><span class="nav-btn-text">公需视频</span><span class="nav-btn-arrow">→</span></button><button type="button" id="nav-public-article-btn" class="nav-btn"><span class="nav-btn-text">公需文章</span><span class="nav-btn-arrow">→</span></button><button type="button" id="nav-specialized-exam-btn" class="nav-btn"><span class="nav-btn-text">专业考试</span><span class="nav-btn-arrow">→</span></button><button type="button" id="nav-public-exam-btn" class="nav-btn"><span class="nav-btn-text">公需考试</span><span class="nav-btn-arrow">→</span></button><button type="button" id="open-ai-helper-btn" class="nav-btn"><span class="nav-btn-text">手动提问</span><span class="nav-btn-arrow">↗</span></button></div><p class="sclpa-hint">手动切换学习板块会结束全能托管；服务启停单独控制。</p></div>
</div>
<div class="sclpa-tab-pane" hidden id="tab-settings" role="tabpanel">
 <div class="panel-section"><div class="section-title">学习与考试</div><div class="setting-row"><label for="speed-slider">学习倍速 · 视频与文章</label><div class="speed-slider-container"><input type="range" id="speed-slider" min="1" max="16" step="0.5" value="${currentPlaybackRate}"><span id="speed-display">${currentPlaybackRate}x</span></div><p class="sclpa-hint">首次默认 6 倍，可调 1–16 倍；以平台保存的进度为准。</p></div><div class="setting-row"><label for="exam-retry-input">考试失败后的重试次数</label><input type="number" id="exam-retry-input" class="api-key-input" min="0" max="3" step="1" value="${normalizeExamRetryLimit(GM_getValue('sclpa_exam_max_retries', 3))}"><p class="sclpa-hint">0 次跳过重试，最多 3 次；纠错会携带本轮累计错误答案。</p></div><div class="setting-row"><label for="answer-channel-select">答题通道模式</label><select id="answer-channel-select" class="api-key-input"><option value="bank_plus_ai">题库 + AI（优先本地题库，未命中用 AI）</option><option value="ai_only">仅 AI（跳过本地题库）</option><option value="bank_only">仅题库（不消耗 API，未命中则暂停/跳过）</option></select><p class="sclpa-hint">已有完整题库时可选“仅题库”零成本答题。</p></div></div>
 <div class="panel-section"><div class="section-title">AI 答题</div><div class="setting-row"><label for="ai-provider-select">AI 服务商</label><select id="ai-provider-select" class="api-key-input">${AI_PROVIDERS.map(p => `<option value="${p.id}">${p.label}</option>`).join('')}</select></div><div class="setting-row"><label for="ai-base-url-input">接口地址 (Base URL)</label><input type="url" id="ai-base-url-input" class="api-key-input" placeholder="https://api.deepseek.com" autocomplete="off" spellcheck="false" value=""><p class="sclpa-hint">支持任意 OpenAI 兼容或 Anthropic 接口；自定义中转请填写到 /v1 或根路径。</p></div><div class="setting-row"><label for="api-key-input">API Key</label><input type="password" id="api-key-input" class="api-key-input" placeholder="请输入您的 API Key" autocomplete="off" spellcheck="false" value=""><div id="api-key-status" role="status" aria-live="polite" class="api-key-status not-configured">未配置 API Key</div></div><button type="button" id="api-key-save-btn" class="panel-btn">保存并检测</button><div class="setting-row"><label for="ai-model-select">答题模型</label><select id="ai-model-select" class="api-key-input" disabled></select><input type="text" id="ai-model-custom-input" class="api-key-input" placeholder="或直接输入自定义模型 ID（如接入点 ID）" autocomplete="off" spellcheck="false" value=""><p class="sclpa-hint">自动获取列表后可下拉选择，也可手动输入自定义模型 ID。</p></div><div class="setting-row"><label for="ai-retry-search-select">错题重试联网检索</label><select id="ai-retry-search-select" class="api-key-input"><option value="local_free">本地免费联网检索（推荐）</option><option value="deepseek_official">DeepSeek 官方联网工具（回退本地）</option><option value="off">关闭</option></select><p class="sclpa-hint">仅在错题复核或重试时触发，自动抓取参考摘要辅助纠错。</p></div></div>
 <div class="panel-section" id="sclpa-background-settings"><div class="section-title">后台与提醒</div><div id="runtime-keep-awake-status" class="sclpa-hint" role="status">尝试保活</div><p class="sclpa-hint">运行时尝试保活，暂停即释放。面板折叠不会暂停任务；系统休眠仍可能中断。</p><div class="setting-row"><label class="sclpa-toggle-label"><input type="checkbox" id="sclpa-block-blur-toggle"><span>拦截页面切屏/失焦监听（可选防暂停，刷新生效）</span></label></div><button type="button" id="test-background-notification-btn" class="sclpa-small-btn sclpa-notification-test">测试桌面通知</button><p class="sclpa-hint">异常页面提醒不受折叠影响。桌面横幅需浏览器或脚本管理器及系统允许通知。</p></div>
</div>
<div class="sclpa-tab-pane" hidden id="tab-tutorial" role="tabpanel">
 <div class="sclpa-help-actions"><button type="button" id="show-release-notes-btn" class="sclpa-small-btn">查看新功能</button><button type="button" id="copy-diagnostics-btn" class="sclpa-small-btn">复制脱敏诊断</button></div>
 <details class="sclpa-guide" open><summary>第一次使用 · 三步开始</summary><ol><li>登录学习平台，选择年度并进入学习页面，确认助手显示“服务运行中”。</li><li>在“设置”调整学习倍速；需要 AI 答题时选择服务商并填入自己的 Key，检测后保存。</li><li>回到“学习”，选择“全能托管”或单个板块。可随时暂停，折叠面板也会继续运行。</li></ol></details>
 <details class="sclpa-guide"><summary>全能托管与手动切换</summary><p>按专业视频、公需视频、公需文章、专业考试、公需考试依次处理。当前板块确认无待处理任务后再前进；结束会停止服务。手动选择板块会结束全能托管，不会替你开启暂停的服务。</p><p>遇到登录失效、验证码或持续异常时，根据页面提醒处理，最后核对平台记录。</p></details>
 <details class="sclpa-guide" id="background-setup-guide"><summary>后台使用前：防冻结设置</summary>${backgroundSetupGuide()}</details>
 <details class="sclpa-guide"><summary>倍速、后台与折叠</summary><p>视频和公需文章共用学习倍速。首次默认 6 倍，范围 1–16 倍。文章等待平台确认完成后才返回。</p><p>折叠只收起界面，学习、切页、答题、提醒和保活继续工作。服务运行时尝试申请后台锁和屏幕唤醒锁，暂停会释放；浏览器冻结或系统休眠无法保证被完全阻止，恢复后不会补算冻结期间的阅读时长。</p></details>
 <details class="sclpa-guide"><summary>AI 服务商、答题通道与错题检索</summary><p>Key 仅保存在本地脚本管理器中。支持 DeepSeek、OpenAI、Gemini、硅基流动、火山方舟、Anthropic 及自定义接口；支持「题库 + AI / 仅 AI / 仅题库」三种答题通道。</p><p>错题重试时可开启联网检索辅助纠错；失败重试可设 0–3 次，累计错答会持久保存在本地题库中。<a href="https://platform.deepseek.com/api_keys" target="_blank" rel="noopener noreferrer">获取 DeepSeek API Key</a></p></details>
 <details class="sclpa-guide"><summary>本地题库 · 记录、预览与导入</summary><p>自动保存默认关闭，首次使用会单独说明。开启后按板块和测试归档；只有平台逐题确认的答案标为正确，未确认显示“未得出”。</p><p>设置中可搜索、预览、导出 ZIP，解压后打开 index.html 离线查看；同格式 JSON/ZIP 可导入为预设题库。匹配完整题干和选项，不要求目录对应；冲突或未确认的答案不会自动使用。关闭记录不影响已有题库检索。</p></details>
 <details class="sclpa-guide"><summary>加载卡住、异常与通知</summary><p>视频持续加载失败时有限重试并跳过，保留未完成状态；反复失败会提醒或暂停。请稍后检查被跳过的课程。</p><p>在设置中测试桌面通知。页面临时回执会自动消失，异常提醒可点“我知道了”；折叠面板后仍可见。真实桌面横幅受浏览器、管理器和系统设置影响。</p></details>
 <details class="sclpa-guide"><summary>面板位置与隐私</summary><p>可拖动标题栏，触屏也支持；折叠状态和位置会记住，“恢复位置”按钮恢复右下角，缩小窗口时会把面板留在屏幕内。</p><p>“复制脱敏诊断”只包含脚本版本、功能状态与资源计数，不含账号、Key、题干或完整页面链接。提交截图时仍请自行遮住个人信息。题库导出含题目正文，请自行保管。</p></details>
 <details class="sclpa-guide"><summary>项目与反馈</summary><p><a href="https://github.com/Cooanyh/zhiyeyaoshi" target="_blank" rel="noopener noreferrer">项目主页</a> · <a href="https://github.com/Cooanyh/zhiyeyaoshi/issues" target="_blank" rel="noopener noreferrer">反馈问题</a></p><p>正式版与 Beta 二选一启用。反馈可附脱敏诊断、复现步骤和遮住个人信息的截图，请勿发送密码、Key 或登录凭据。</p></details>
 <details class="sclpa-guide" id="sclpa-donate-guide"><summary>赞助支持作者</summary><p>完全自愿、金额随意，所有功能永久免费开源。如果脚本帮你省下了时间，欢迎请作者喝杯咖啡支持持续适配与维护。</p><div class="sclpa-donate-actions"><button type="button" id="sclpa-help-donate-toggle" class="sclpa-small-btn">展开收款码</button><button type="button" id="sclpa-help-donate-open" class="sclpa-small-btn">独立赞赏页 ↗</button></div><div id="sclpa-help-donate-box" class="sclpa-donate-qr-box" hidden><div class="sclpa-donate-tabs"><button type="button" class="sclpa-donate-ch-btn active" data-donate-scope="help" data-channel="wechat">微信赞赏（推荐）</button><button type="button" class="sclpa-donate-ch-btn" data-donate-scope="help" data-channel="alipay">支付宝</button></div><div class="sclpa-donate-qr-wrap"><img id="sclpa-help-donate-qr" class="sclpa-donate-qr-img" alt="赞赏二维码"><div id="sclpa-help-donate-fallback" class="sclpa-donate-qr-fallback" hidden>二维码加载失败，请点击上方「独立赞赏页」查看。</div></div></div></details>
</div></div><div class="sclpa-footer">折叠仍运行 · 暂停会释放保活 · 进度以平台为准</div>
`;

            if (document.body) {
                document.body.appendChild(panel);
                if (pendingAutomationNotice) renderAutomationNotice();
                debugLog('[Script] Modern Mode Switcher Panel appended to body.');
            } else {
                console.error('[Script Error] document.body is not available when trying to append Mode Switcher Panel.');
                isModePanelCreated = false;
                return;
            }

            questionBank.mount(panel);
            mountDonateHelpControls(panel);

            // Tab switching functionality
            const tabBtns = panel.querySelectorAll('.tab-btn');
            const tabContents = panel.querySelectorAll('.sclpa-tab-pane');
            
            tabBtns.forEach(btn => {
                btn.onclick = () => {
                    const targetTab = btn.dataset.tab;
                    
                    tabBtns.forEach(b => { b.classList.remove('active'); b.setAttribute('aria-selected','false'); b.tabIndex=-1; });
                    tabContents.forEach(c => { c.hidden = c.id !== `tab-${targetTab}`; });
                    
                    btn.classList.add('active'); btn.setAttribute('aria-selected','true'); btn.tabIndex=0;
                    panel.querySelector('#mode-switcher-content').scrollTop = 0;
                };
            });

            document.getElementById('test-background-notification-btn')?.addEventListener('click', async () => {
                try {
                    if (typeof GM_notification !== 'function' && typeof Notification === 'function' && Notification.permission === 'default') {
                        await Notification.requestPermission();
                    }
                    if (await notifyBackgroundException('test', true)) {
                        showAutomationNotice('已请求发送测试通知。若未显示，请检查浏览器和系统通知设置。', { autoHideMs: 8000 });
                    }
                } catch (_) { showAutomationNotice('通知权限未能启用，请检查浏览器和系统通知设置。'); }
            });

            // Service toggle
            const serviceBtn = document.getElementById('service-toggle-btn');
            const statusDot = document.getElementById('status-dot');
            const statusText = document.getElementById('status-text');
            
            const updateServiceButton = (isActive) => {
                if (serviceBtn) {
                    serviceBtn.innerText = isActive ? '⏸️ 暂停服务' : '▶️ 启动服务';
                    serviceBtn.className = 'panel-btn ' + (isActive ? 'service-btn-active' : 'service-btn-paused');
                }
                if (statusDot) {
                    statusDot.className = 'status-dot ' + (isActive ? 'active' : 'paused');
                }
                if (statusText) {
                    statusText.innerText = isActive ? '服务运行中' : '服务已暂停';
                }
            };
            updateServiceButton(isServiceActive);

            if (serviceBtn) {
                serviceBtn.onclick = () => {
                    const active = !isServiceActive;
                    if (active) resetVideoLoadFailures();
                    setRuntimeServiceActive(active);
                    if (active) mainLoop();
                };
            }

            // Speed slider
            const speedSlider = document.getElementById('speed-slider');
            const speedDisplay = document.getElementById('speed-display');
            
            if (speedSlider) {
                speedSlider.addEventListener('input', () => {
                    if (speedDisplay) speedDisplay.textContent = `${speedSlider.value}x`;
                });
                speedSlider.addEventListener('change', () => {
                    const newRate = parseFloat(speedSlider.value);
                    GM_setValue('sclpa_playback_rate', newRate);
                    debugLog(`[Script] 学习倍速设置为: ${newRate}x，应用到视频和文章计时。`);
                    applyCurrentVideoSpeed();
                    
                    if (!runtimeUiState.speedChangeAlertShown) {
                        scriptSetTimeout(() => {
                            showAutomationNotice(`学习倍速已更新为 ${newRate}x。`, { autoHideMs: 6000 });
                            runtimeUiState.speedChangeAlertShown = true;
                            GM_setValue('sclpa_speed_alert_shown', true);
                        }, 100);
                    }
                });
            }

            // 重试次数 0–3：0 跳过错题重试，默认 3 次。
            const examRetryInput = document.getElementById('exam-retry-input');
            if (examRetryInput) {
                examRetryInput.addEventListener('change', () => {
                    const value = normalizeExamRetryLimit(examRetryInput.value);
                    examRetryInput.value = value;
                    GM_setValue('sclpa_exam_max_retries', value);
                    debugLog(`[Script] 考试失败自动重试次数设置为: ${value}`);
                });
            }

            const answerChannelSelect = document.getElementById('answer-channel-select');
            if (answerChannelSelect) {
                answerChannelSelect.value = getAnswerChannelMode();
                answerChannelSelect.addEventListener('change', () => {
                    GM_setValue('sclpa_answer_channel', answerChannelSelect.value || 'bank_plus_ai');
                });
            }

            const blockBlurToggle = document.getElementById('sclpa-block-blur-toggle');
            if (blockBlurToggle) {
                blockBlurToggle.checked = GM_getValue('sclpa_block_page_blur', false) === true;
                blockBlurToggle.addEventListener('change', () => {
                    GM_setValue('sclpa_block_page_blur', blockBlurToggle.checked);
                    showAutomationNotice('切屏/失焦拦截设置已保存，刷新页面后生效。', { autoHideMs: 4000 });
                });
            }

            mountDeepseekSettings();

            // Navigation buttons
            const navAllInOneBtn = document.getElementById('nav-all-in-one-btn');
            const navSpecializedBtn = document.getElementById('nav-specialized-btn');
            const navPublicVideoBtn = document.getElementById('nav-public-video-btn');
            const navPublicArticleBtn = document.getElementById('nav-public-article-btn');
            const navSpecializedExamBtn = document.getElementById('nav-specialized-exam-btn');
            const navPublicExamBtn = document.getElementById('nav-public-exam-btn');
            const collapseBtn = document.getElementById('mode-switcher-toggle-collapse');

            if (collapseBtn) {
                collapseBtn.onclick = () => {
                    setPanelCollapsed(panel, !panel.classList.contains('collapsed'));
                };
            }

            if (navAllInOneBtn) {
                updateAllInOneButton();
                navAllInOneBtn.onclick = () => startAllInOneMode();
            }

            if (navSpecializedBtn) {
                navSpecializedBtn.onclick = () => {
                    stopAllInOneMode('已因手动切换到专业课程而停止');
                    GM_setValue('sclpa_nav_context', 'course');
                    window.location.href = 'https://zyys.ihehang.com/#/specialized';
                };
            }

            if (navPublicVideoBtn) {
                navPublicVideoBtn.onclick = () => {
                    stopAllInOneMode('已因手动切换到公需课视频而停止');
                    GM_setValue('sclpa_public_target', 'video');
                    GM_setValue('sclpa_nav_context', 'course');
                    window.location.href = 'https://zyys.ihehang.com/#/publicDemand';
                };
            }

            if (navPublicArticleBtn) {
                navPublicArticleBtn.onclick = () => {
                    stopAllInOneMode('已因手动切换到公需课文章而停止');
                    GM_setValue('sclpa_public_target', 'article');
                    GM_setValue('sclpa_nav_context', 'course');
                    window.location.href = 'https://zyys.ihehang.com/#/publicDemand';
                };
            }

            if (navSpecializedExamBtn) {
                navSpecializedExamBtn.onclick = () => {
                    stopAllInOneMode('已因手动切换到专业课考试而停止');
                    GM_setValue('sclpa_nav_context', 'exam');
                    window.location.href = 'https://zyys.ihehang.com/#/onlineExam';
                };
            }

            if (navPublicExamBtn) {
                navPublicExamBtn.onclick = () => {
                    stopAllInOneMode('已因手动切换到公需课考试而停止');
                    GM_setValue('sclpa_nav_context', 'exam');
                    window.location.href = 'https://zyys.ihehang.com/#/openOnlineExam';
                };
            }

            if (panel && document.getElementById('mode-switcher-header')) {
                makeDraggable(panel, document.getElementById('mode-switcher-header'));
            }
            mountPanelExperience(panel);
            debugLog('[Script] Modern Mode Switcher Panel creation attempted and event listeners attached.');

        } catch (e) {
            console.error('[Script Error] Error creating Modern Mode Switcher Panel:', e);
            isModePanelCreated = false;
        }
    }

    /**
     * Create AI helper panel, ensuring it's always new
     */
    /**
     * Create modern AI helper panel
     */
    function createManualAiHelper() {
        const existingPanel = document.getElementById('ai-helper-panel');
        if (existingPanel) {
            existingPanel.remove();
            debugLog('[Script] Removed existing AI helper panel.');
        }
        debugLog('[Script] Attempting to create Modern AI Helper Panel...');

        try {
            if (!isAiStyleInstalled) {
            installUiStyle(`
                /* AI Helper Panel - Unified Light Productivity Design */
                #ai-helper-panel {
                    position: fixed;
                    box-sizing: border-box;
                    bottom: 20px;
                    right: 420px;
                    width: 400px;
                    max-width: 90vw;
                    background: #FFFFFF;
                    border-radius: 16px;
                    box-shadow: 0 16px 48px rgba(15, 23, 42, 0.16), 0 2px 8px rgba(15, 23, 42, 0.06);
                    z-index: 99999;
                    font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'PingFang SC', 'Segoe UI Variable', 'Microsoft YaHei', sans-serif;
                    display: flex;
                    flex-direction: column;
                    overflow: hidden;
                    transition: box-shadow 0.2s ease;
                    border: 1px solid rgba(15, 23, 42, 0.09);
                }

                #ai-helper-panel:hover {
                    box-shadow: 0 20px 56px rgba(15, 23, 42, 0.20), 0 4px 12px rgba(15, 23, 42, 0.08);
                }

                #ai-helper-header {
                    padding: 13px 18px;
                    background: #F8FAFC;
                    color: #0F172A;
                    font-weight: 600;
                    cursor: move;
                    user-select: none;
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    border-bottom: 1px solid #E5E9F0;
                }

                #ai-helper-header h3 {
                    margin: 0;
                    font-size: 14px;
                    display: flex;
                    align-items: center;
                    gap: 8px;
                    letter-spacing: -0.01em;
                }

                #ai-helper-close-btn {
                    background: transparent;
                    border: none;
                    color: #64748B;
                    font-size: 16px;
                    cursor: pointer;
                    padding: 4px 10px;
                    border-radius: 8px;
                    transition: all 0.15s ease;
                    line-height: 1;
                }

                #ai-helper-close-btn:hover {
                    background: #E2E8F0;
                    color: #0F172A;
                }

                #ai-helper-content {
                    padding: 16px;
                    background: #FFFFFF;
                    display: flex;
                    flex-direction: column;
                    gap: 12px;
                }

                #ai-helper-textarea {
                    width: 100%;
                    box-sizing: border-box;
                    height: 120px;
                    padding: 11px 12px;
                    border: 1px solid #D5DCE6;
                    border-radius: 10px;
                    resize: vertical;
                    font-size: 13px;
                    transition: border-color 0.15s ease, box-shadow 0.15s ease;
                    font-family: inherit;
                    color: #0F172A;
                    background: #F8FAFC;
                    line-height: 1.55;
                }

                #ai-helper-textarea:focus {
                    outline: none;
                    border-color: #1677FF;
                    background: #FFFFFF;
                    box-shadow: 0 0 0 3px rgba(22, 119, 255, 0.14);
                }

                #ai-helper-textarea::placeholder {
                    color: #94A3B8;
                }

                #ai-helper-submit-btn {
                    padding: 10px 20px;
                    background: #1677FF;
                    color: #FFFFFF;
                    border: none;
                    border-radius: 9px;
                    cursor: pointer;
                    font-size: 13px;
                    font-weight: 600;
                    transition: all 0.15s ease;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    gap: 8px;
                    font-family: inherit;
                }

                #ai-helper-submit-btn:hover {
                    background: #0958D9;
                }

                #ai-helper-submit-btn:disabled {
                    background: #E2E8F0;
                    color: #94A3B8;
                    cursor: not-allowed;
                }

                #ai-helper-result {
                    padding: 12px;
                    background: #F8FAFC;
                    border-radius: 10px;
                    min-height: 80px;
                    max-height: 250px;
                    overflow-y: auto;
                    white-space: pre-wrap;
                    word-wrap: break-word;
                    font-size: 13px;
                    line-height: 1.6;
                    color: #1E293B;
                    border: 1px solid #E5E9F0;
                }

                #ai-helper-result::-webkit-scrollbar {
                    width: 6px;
                }

                #ai-helper-result::-webkit-scrollbar-track {
                    background: transparent;
                }

                #ai-helper-result::-webkit-scrollbar-thumb {
                    background: #CBD5E1;
                    border-radius: 4px;
                }

                #ai-key-warning {
                    color: #92400E;
                    font-size: 12px;
                    padding: 10px 12px;
                    background: #FFFBEB;
                    border-radius: 9px;
                    display: flex;
                    align-items: flex-start;
                    gap: 8px;
                    border: 1px solid #FDE68A;
                    line-height: 1.5;
                }

                .ai-thinking {
                    display: flex;
                    align-items: center;
                    gap: 10px;
                    color: #1677FF;
                }

                .ai-thinking-dot {
                    display: flex;
                    gap: 4px;
                }

                .ai-thinking-dot span {
                    width: 7px;
                    height: 7px;
                    background: #1677FF;
                    border-radius: 50%;
                    animation: fluentBounce 1.4s infinite ease-in-out both;
                }

                .ai-thinking-dot span:nth-child(1) {
                    animation-delay: -0.32s;
                }

                .ai-thinking-dot span:nth-child(2) {
                    animation-delay: -0.16s;
                }

                @keyframes fluentBounce {
                    0%, 80%, 100% {
                        transform: scale(0);
                    }
                    40% {
                        transform: scale(1);
                    }
                }

                .ai-result-label {
                    font-size: 12px;
                    color: #64748B;
                    margin-bottom: -4px;
                    font-weight: 600;
                    display: flex;
                    align-items: center;
                    gap: 6px;
                }
                @media (max-width: 860px) {
                    #ai-helper-panel { right: 12px; max-width: calc(100vw - 24px); }
                }
            `);
                isAiStyleInstalled = true;
            }
            
            const panel = document.createElement('div');
            panel.id = 'ai-helper-panel';
            panel.innerHTML = `
                <div id="ai-helper-header">
                    <h3>🤖 AI 问答助手</h3>
                    <button id="ai-helper-close-btn">✕</button>
                </div>
                <div id="ai-helper-content">
                    <textarea id="ai-helper-textarea" placeholder="💡 输入您的问题...&#10;&#10;示例：复制所有考试题目及选项，AI将自动分析并给出答案"></textarea>
                    <div id="ai-key-warning" hidden>
                        ⚠️ 请先在控制面板的"设置"标签页中配置您的 DeepSeek API Key
                    </div>
                    <button id="ai-helper-submit-btn">
                        <span>🚀</span>
                        <span>向 AI 提问</span>
                    </button>
                    <div class="ai-result-label">💬 AI 回答：</div>
                    <div id="ai-helper-result">
                        <span class="sclpa-ai-placeholder">请在上方输入您的问题...</span>
                    </div>
                </div>
            `;
            
            if (document.body) {
                document.body.appendChild(panel);
                const mainPanel = document.getElementById('mode-switcher-panel');
                const mainRect = mainPanel?.getBoundingClientRect();
                if (mainRect && mainRect.left >= panel.offsetWidth + 24) {
                    panel.style.right = (window.innerWidth - mainRect.left + 12) + 'px';
                }
                panel.style.zIndex = '2147483601';
                if (mainPanel) mainPanel.style.zIndex = '2147483600';
                clampFloatingPanel(panel);
                debugLog('[Script] Modern AI Helper Panel appended to body.');
            } else {
                console.error('[Script Error] document.body is not available when trying to append AI Helper Panel.');
                return;
            }

            // Get elements
            const submitBtn = document.getElementById('ai-helper-submit-btn');
            const closeBtn = document.getElementById('ai-helper-close-btn');
            const textarea = document.getElementById('ai-helper-textarea');
            const resultDiv = document.getElementById('ai-helper-result');
            const keyWarning = document.getElementById('ai-key-warning');

            // Check API Key status
            const resolvedCfg = resolveAiConfig();
            const isApiKeyConfigured = resolvedCfg.apiKey &&
                                       !resolvedCfg.apiKey.includes('请在此处');
            
            if (keyWarning && submitBtn) {
                if (!isApiKeyConfigured) {
                    keyWarning.hidden = false;
                    submitBtn.disabled = true;
                }
            }

            if (closeBtn) {
                closeBtn.onclick = () => { 
                    if (panel) panel.remove(); 
                };
            }

            if (submitBtn && textarea && resultDiv) {
                submitBtn.onclick = async () => {
                    const question = textarea.value.trim();
                    if (!question) { 
                        resultDiv.innerHTML = '<span class="sclpa-ai-error">❌ 错误：问题不能为空！</span>'; 
                        return; 
                    }
                    const liveCfg = resolveAiConfig();
                    if (!liveCfg.apiKey || liveCfg.apiKey.includes('请在此处')) {
                        resultDiv.innerHTML = '<span class="sclpa-ai-error">❌ 错误：请先在控制面板中设置您的 API Key！</span>';
                        return;
                    }

                    submitBtn.disabled = true;
                    submitBtn.innerHTML = '<span class="ai-thinking"><span class="ai-thinking-dot"><span></span><span></span><span></span></span><span>AI思考中...</span>';
                    resultDiv.innerHTML = '<div class="ai-thinking"><span class="ai-thinking-dot"><span></span><span></span><span></span></span><span>正在向AI发送请求...</span></div>';
                    
                    try {
                        const answer = await askAiForAnswer(question);
                        resultDiv.textContent = String(answer);
                    } catch (error) {
                        resultDiv.textContent = '请求失败：' + String(error);
                    } finally {
                        submitBtn.disabled = false;
                        submitBtn.innerHTML = '<span>🚀</span><span>向 AI 提问</span>';
                    }
                };
            }

            if (panel && document.getElementById('ai-helper-header')) {
                makeDraggable(panel, document.getElementById('ai-helper-header'));
            }
            debugLog('[Script] Modern AI Helper Panel creation attempted and event listeners attached.');

        } catch (e) {
            console.error('[Script Error] Error creating Modern AI Helper Panel:', e);
        }
    }

    /**
     * Make UI panel draggable
     * @param {HTMLElement} panel - The panel element to be dragged.
     * @param {HTMLElement} header - The header element that acts as the drag handle.
     */
    function makeDraggable(panel, header) {
        let pointer = null, offsetX = 0, offsetY = 0;
        header.addEventListener('pointerdown', event => {
            if (event.button !== 0 || event.isPrimary === false || event.target.closest('button,input,select,a,summary')) return;
            const rect = panel.getBoundingClientRect();
            pointer = event.pointerId; offsetX = event.clientX - rect.left; offsetY = event.clientY - rect.top;
            panel.style.left = rect.left + 'px'; panel.style.top = rect.top + 'px'; panel.style.right = 'auto'; panel.style.bottom = 'auto';
            header.style.cursor = 'grabbing'; panel.style.userSelect = 'none';
            try { header.setPointerCapture(pointer); } catch (_) {}
            event.preventDefault();
        });
        header.addEventListener('pointermove', event => {
            if (pointer !== event.pointerId) return;
            panel.style.left = (event.clientX - offsetX) + 'px'; panel.style.top = (event.clientY - offsetY) + 'px';
            clampFloatingPanel(panel); positionFloatingNotices();
        });
        const end = event => {
            if (pointer !== event.pointerId) return;
            const old = pointer; pointer = null; header.style.cursor = 'move'; panel.style.userSelect = '';
            try { if (header.hasPointerCapture(old)) header.releasePointerCapture(old); } catch (_) {}
            if (panel.id === 'mode-switcher-panel') { const rect = panel.getBoundingClientRect(); GM_setValue('sclpa_panel_position', {x:rect.left,y:rect.top}); }
        };
        header.addEventListener('pointerup', end);
        header.addEventListener('pointercancel', end);
        header.addEventListener('lostpointercapture', end);
    }

    // ===================================================================================
    // --- AI 调用 (AI Invocation) ---
    // ===================================================================================

    function mapAiHttpError(code, bodyText) {
        const hints = {
            401: 'API Key 无效或已过期 (401)',
            402: '账户余额不足 (402)',
            403: '访问被拒绝，请检查 API Key 权限 (403)',
            413: '请求内容过长 (413)',
            429: '请求过于频繁或触发限流 (429)',
            503: 'AI 服务暂不可用 (HTTP 503)'
        };
        const hint = hints[code] || `AI 请求失败 (HTTP ${Number(code) || 0})`;
        let msg = '';
        try {
            const j = JSON.parse(bodyText || '{}');
            msg = j?.error?.message || j?.message || '';
        } catch (_) {}
        return msg ? `${hint}: ${msg}` : hint;
    }

    function isExamRetryCorrectionPrompt(question, systemPromptOverride) {
        if (systemPromptOverride === EXAM_CORRECTION_SYSTEM_PROMPT || systemPromptOverride === EXAM_NO_REVIEW_CORRECTION_SYSTEM_PROMPT) {
            return true;
        }
        const text = String(question || '');
        return ['错题', '纠正', '修正', '上一轮', '错误答案', '重新作答', '复核', '已排除', '重试历史', '已确认错答']
            .some(kw => text.includes(kw));
    }

    function cleanHtmlSnippet(raw) {
        return String(raw || '')
            .replace(/<(?:script|style)[^>]*>[\s\S]*?<\/(?:script|style)>/gi, ' ')
            .replace(/<[^>]+>/g, ' ')
            .replace(/&nbsp;/gi, ' ')
            .replace(/&amp;/gi, '&')
            .replace(/&lt;/gi, '<')
            .replace(/&gt;/gi, '>')
            .replace(/&quot;/gi, '"')
            .replace(/&#39;/gi, "'")
            .replace(/\s+/g, ' ')
            .trim();
    }

    function extractSearchQuery(question) {
        const lines = String(question || '').split('\n').map(l => l.trim()).filter(Boolean);
        const first = lines.find(l => l.length > 6 && !/^(?:以下|请按|请保留|选项[:：]?$)/.test(l)) || lines[0] || '';
        return first
            .replace(/^(?:第\s*)?\d+\s*[、.．:：)）题]\s*/, '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 80);
    }

    function searchLocalWeb(query) {
        const cleaned = String(query || '').replace(/\s+/g, ' ').trim().slice(0, 80);
        if (!cleaned) return Promise.resolve([]);
        return new Promise(resolve => {
            try {
                GM_xmlhttpRequest({
                    method: 'GET',
                    url: `https://m.so.com/s?q=${encodeURIComponent(cleaned)}`,
                    timeout: 8000,
                    onload: resp => {
                        if (resp.status !== 200 || !resp.responseText) { resolve([]); return; }
                        const html = resp.responseText;
                        const regex = /<h3[^>]*class="[^"]*res-title[^"]*"[^>]*>([\s\S]*?)<\/h3>([\s\S]{0,900})/gi;
                        const out = [];
                        let m;
                        while ((m = regex.exec(html)) !== null && out.length < 3) {
                            const title = cleanHtmlSnippet(m[1]);
                            const snippet = cleanHtmlSnippet(m[2]).slice(0, 160);
                            if (title || snippet) out.push(`- ${title}：${snippet}`);
                        }
                        resolve(out);
                    },
                    onerror: () => resolve([]),
                    ontimeout: () => resolve([])
                });
            } catch (_) {
                resolve([]);
            }
        });
    }

    function searchDeepSeekOfficial(baseUrl, apiKey, query) {
        const cleaned = String(query || '').replace(/\s+/g, ' ').trim().slice(0, 80);
        if (!cleaned || !apiKey) return searchLocalWeb(cleaned);
        return new Promise(resolve => {
            try {
                GM_xmlhttpRequest({
                    method: 'POST',
                    url: `${normalizeAiBaseUrl(baseUrl)}/tools/search`,
                    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
                    data: JSON.stringify({ query: cleaned, count: 4, need_content: false }),
                    timeout: 8000,
                    onload: async resp => {
                        if (resp.status === 200 && resp.responseText) {
                            try {
                                const arr = JSON.parse(resp.responseText)?.results;
                                if (Array.isArray(arr) && arr.length) {
                                    const out = arr.map(o => {
                                        const title = String(o?.title || '').trim();
                                        const snippet = String(o?.summary || o?.snippet || '').trim().slice(0, 200);
                                        return (title || snippet) ? `- ${title}：${snippet}` : '';
                                    }).filter(Boolean);
                                    if (out.length) { resolve(out); return; }
                                }
                            } catch (_) {}
                        }
                        resolve(await searchLocalWeb(cleaned));
                    },
                    onerror: async () => resolve(await searchLocalWeb(cleaned)),
                    ontimeout: async () => resolve(await searchLocalWeb(cleaned))
                });
            } catch (_) {
                searchLocalWeb(cleaned).then(resolve);
            }
        });
    }

    async function fetchRetrySearchRefs(cfg, question, systemPromptOverride) {
        const mode = String(GM_getValue('sclpa_ai_retry_search', 'local_free') || 'local_free');
        if (mode === 'off' || !isExamRetryCorrectionPrompt(question, systemPromptOverride)) return [];
        const query = extractSearchQuery(question);
        if (!query) return [];
        if (mode === 'deepseek_official' && cfg.apiKey && !cfg.apiKey.includes('请在此处')) {
            return searchDeepSeekOfficial(cfg.baseUrl, cfg.apiKey, query);
        }
        return searchLocalWeb(query);
    }

    // 输入防抖检测与多服务商/模型选择；旧请求结果不覆盖当前配置。
    function mountDeepseekSettings() {
        const providerSelect = document.getElementById('ai-provider-select');
        const baseUrlInput = document.getElementById('ai-base-url-input');
        const input = document.getElementById('api-key-input');
        const status = document.getElementById('api-key-status');
        const save = document.getElementById('api-key-save-btn');
        const select = document.getElementById('ai-model-select');
        const customModelInput = document.getElementById('ai-model-custom-input');
        const retrySearchSelect = document.getElementById('ai-retry-search-select');
        if (!input || !status || !save || !select) return;

        let generation = 0, debounce = null, watchdog = null, request = null, models = [], detectedKey = '';
        const savedKey = () => String(GM_getValue('sclpa_deepseek_api_key', '') || '').trim();
        const setStatus = (message, ok = false) => {
            status.className = 'api-key-status ' + (ok ? 'configured' : 'not-configured');
            status.textContent = message;
        };

        function currentProviderMeta() {
            return getAiProviderMeta(providerSelect ? providerSelect.value : GM_getValue('sclpa_ai_provider', 'deepseek'));
        }

        function currentBaseUrl() {
            const raw = baseUrlInput ? baseUrlInput.value.trim() : '';
            return normalizeAiBaseUrl(raw || currentProviderMeta().baseUrl);
        }

        function renderModels(ids, selected) {
            select.replaceChildren();
            const defaultModel = currentProviderMeta().defaultModel;
            ids.forEach(id => {
                const option = document.createElement('option');
                option.value = id;
                option.textContent = id + (id === defaultModel ? '（默认）' : '');
                select.append(option);
            });
            select.value = selected;
            select.disabled = !ids.length;
            if (customModelInput && selected) customModelInput.value = selected;
        }

        function invalidate() {
            generation++;
            if (debounce !== null) { scriptClearTimeout(debounce); debounce = null; }
            if (watchdog !== null) { scriptClearTimeout(watchdog); watchdog = null; }
            const old = request; request = null;
            try { old?.abort?.(); } catch (_) {}
            return generation;
        }

        function applyModel(explicitModel) {
            const chosen = String(explicitModel || (customModelInput?.value.trim()) || select.value || '').trim();
            if (!chosen || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/.test(chosen)) return;
            aiModel = chosen;
            GM_setValue('sclpa_deepseek_model', aiModel);
        }

        function check(key, epoch) {
            const meta = currentProviderMeta();
            const baseUrl = currentBaseUrl();
            if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) {
                setStatus('请先填写有效的接口地址 (Base URL)。');
                return;
            }
            if (meta.format === 'anthropic') {
                const chosen = ANTHROPIC_DEFAULT_MODELS.includes(aiModel) ? aiModel : ANTHROPIC_DEFAULT_MODELS[0];
                models = [...ANTHROPIC_DEFAULT_MODELS];
                detectedKey = key;
                renderModels(models, chosen);
                applyModel(chosen);
                setStatus(`Anthropic 配置已就绪，内置 ${models.length} 个常用模型；也可手动输入自定义模型 ID。`, true);
                return;
            }
            let settled = false;
            const current = () => !settled && epoch === generation && input.isConnected && candidateKey() === key;
            function finish(message, ok = false) {
                if (!current()) return false;
                settled = true;
                if (watchdog !== null) { scriptClearTimeout(watchdog); watchdog = null; }
                request = null;
                setStatus(message, ok);
                return true;
            }
            setStatus(`正在检测 ${meta.label} API Key 并获取可用模型…`);
            watchdog = scriptSetTimeout(() => {
                const old = request;
                if (finish('检测超时，请检查网络或手动输入模型 ID 后保存。')) { try { old?.abort?.(); } catch (_) {} }
            }, 15500);
            try {
                const handle = GM_xmlhttpRequest({
                    method: 'GET',
                    url: `${baseUrl}/models`,
                    headers: { Authorization: `Bearer ${key}` },
                    timeout: 15000,
                    onload: response => {
                        if (!current()) return;
                        if (response.status !== 200) {
                            finish(mapAiHttpError(response.status, response.responseText));
                            return;
                        }
                        let ids;
                        try {
                            const body = JSON.parse(response.responseText);
                            if (!Array.isArray(body.data)) throw Error();
                            ids = [...new Set(body.data.filter(m => m && typeof m.id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/.test(m.id) && (!Array.isArray(m.output_modalities) || m.output_modalities.includes('text'))).map(m => m.id))].slice(0, 200);
                        } catch (_) {
                            finish('模型列表格式异常，可直接在下方手动输入模型 ID 使用。');
                            return;
                        }
                        if (!ids.length) {
                            finish('鉴权通过，但没有返回可用于答题的文本模型，可在下方手动输入模型 ID。');
                            return;
                        }
                        const fallbackDefault = meta.defaultModel || ids[0];
                        const previous = key === savedKey() ? aiModel : fallbackDefault;
                        const chosen = ids.includes(previous) ? previous : (ids.includes(fallbackDefault) ? fallbackDefault : ids[0]);
                        ids.sort((a, b) => a === fallbackDefault ? -1 : b === fallbackDefault ? 1 : 0);
                        models = ids; detectedKey = key;
                        renderModels(ids, chosen);
                        applyModel(chosen);
                        const fallbackNote = (fallbackDefault === 'deepseek-flash' && !ids.includes('deepseek-flash')) ? '；未提供 deepseek-flash，已选可用模型' : '';
                        finish(`鉴权通过，已获取 ${ids.length} 个可用模型${fallbackNote}。${key === savedKey() ? '' : ' Key 尚未保存。'}`, true);
                    },
                    onerror: () => finish('网络连接失败，请检查接口地址或网络后重试。'),
                    ontimeout: () => finish('检测超时，请检查网络后重试。'),
                    onabort: () => finish('检测已取消，可点击“保存并检测”重试。')
                });
                if (current()) request = handle;
            } catch (_) {
                finish('无法发起模型检测，请检查脚本管理器的网络访问权限。');
            }
        }

        function schedule(immediate = false) {
            const epoch = invalidate(), key = candidateKey();
            models = []; detectedKey = ''; renderModels([], '');
            if (!immediate && !input.value.trim()) {
                setStatus(savedKey() && !savedKey().includes('请在此处') ? 'API Key 已配置；输入新 Key 可替换，或点击“保存并检测”。' : '请输入 API Key；输入后将自动检测。');
                return;
            }
            if (!key || key.includes('请在此处')) { setStatus('请输入 API Key；输入后将自动检测。'); return; }
            if (key.length > 512 || /[\r\n]/.test(key)) { setStatus('API Key 格式无效，请检查输入。'); return; }
            setStatus(`待检测；Key 将发送至 ${currentBaseUrl() || '目标接口'}。`);
            if (immediate) check(key, epoch);
            else debounce = scriptSetTimeout(() => { debounce = null; check(key, epoch); }, 800);
        }

        function candidateKey() { return input.value.trim() || savedKey(); }

        const initCfg = resolveAiConfig();
        if (providerSelect) providerSelect.value = initCfg.provider;
        if (baseUrlInput) baseUrlInput.value = initCfg.baseUrl;
        if (customModelInput) customModelInput.value = initCfg.model;
        if (retrySearchSelect) {
            retrySearchSelect.value = String(GM_getValue('sclpa_ai_retry_search', 'local_free') || 'local_free');
            retrySearchSelect.addEventListener('change', () => {
                GM_setValue('sclpa_ai_retry_search', retrySearchSelect.value || 'local_free');
            });
        }

        input.value = '';
        input.placeholder = (savedKey() && !savedKey().includes('请在此处')) ? 'API Key 已配置；输入新 Key 可替换' : '请输入您的 API Key';
        renderModels([initCfg.model], initCfg.model);
        select.disabled = true;
        setStatus((savedKey() && !savedKey().includes('请在此处')) ? 'API Key 已配置；编辑后自动检测，也可点击“保存并检测”。' : '请输入 API Key；输入后将自动检测。');

        if (providerSelect) {
            providerSelect.addEventListener('change', () => {
                const meta = currentProviderMeta();
                GM_setValue('sclpa_ai_provider', meta.id);
                GM_setValue('sclpa_ai_format', meta.format);
                if (baseUrlInput && meta.baseUrl) {
                    baseUrlInput.value = meta.baseUrl;
                    GM_setValue('sclpa_ai_base_url', meta.baseUrl);
                }
                if (meta.defaultModel) {
                    aiModel = meta.defaultModel;
                    GM_setValue('sclpa_deepseek_model', aiModel);
                    renderModels([aiModel], aiModel);
                }
                if (candidateKey() && !candidateKey().includes('请在此处')) schedule(true);
            });
        }

        if (baseUrlInput) {
            baseUrlInput.addEventListener('change', () => {
                const norm = normalizeAiBaseUrl(baseUrlInput.value);
                baseUrlInput.value = norm;
                GM_setValue('sclpa_ai_base_url', norm);
            });
        }

        input.oninput = () => schedule();
        select.onchange = () => {
            if (!models.includes(select.value)) return;
            if (customModelInput) customModelInput.value = select.value;
            applyModel(select.value);
            setStatus(`已选择 ${select.value}，立即用于后续答题。`, true);
        };
        if (customModelInput) {
            customModelInput.addEventListener('change', () => {
                const val = customModelInput.value.trim();
                if (val) {
                    applyModel(val);
                    setStatus(`已设置模型：${val}`, true);
                }
            });
        }

        save.onclick = () => {
            const key = candidateKey();
            if (!key || key.includes('请在此处') || key.length > 512 || /[\r\n]/.test(key)) {
                setStatus('请输入有效的 API Key。');
                return;
            }
            const meta = currentProviderMeta();
            const baseUrl = currentBaseUrl();
            if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) {
                setStatus('请填写有效的接口地址 (Base URL)。');
                return;
            }
            GM_setValue('sclpa_ai_provider', meta.id);
            GM_setValue('sclpa_ai_format', meta.format);
            GM_setValue('sclpa_ai_base_url', baseUrl);
            GM_setValue('sclpa_deepseek_api_key', key);
            CONFIG.AI_API_SETTINGS.API_KEY = key;
            aiApiKey = key;
            if (customModelInput?.value.trim()) {
                applyModel(customModelInput.value.trim());
            }
            input.value = '';
            input.placeholder = 'API Key 已配置；输入新 Key 可替换';
            const submit = document.getElementById('ai-helper-submit-btn'); if (submit) submit.disabled = false;
            const warning = document.getElementById('ai-key-warning'); if (warning) warning.hidden = true;
            schedule(true);
        };
        nativeWinAddEventListener('pagehide', () => { invalidate(); models = []; detectedKey = ''; });
    }

    /**
     * Send request to configured AI provider and get answer
     * @param {string} question - User's question
     * @returns {Promise<string>}
     */
    async function askAiForAnswer(question, systemPromptOverride) {
        const cfg = resolveAiConfig();
        if (!cfg.apiKey || cfg.apiKey.includes('请在此处')) {
            throw 'API Key 未设置或不正确，请在控制面板中设置！';
        }
        if (!cfg.baseUrl || !/^https?:\/\//i.test(cfg.baseUrl)) {
            throw 'AI 接口地址无效，请在控制面板中检查！';
        }

        const systemPrompt = systemPromptOverride || '你是一个乐于助人的问题回答助手。聚焦于执业药师相关的内容，请根据用户提出的问题，提供准确、清晰的解答。注意回答时仅仅包括答案，不允许其他额外任何解释，输出为一行一道题目的答案，答案只能是题目序号:字母选项，不能包含文字内容。单选输出示例：1.A。多选输出示例：1.ABC。';
        let userContent = String(question || '');
        const refs = await fetchRetrySearchRefs(cfg, userContent, systemPromptOverride);
        if (refs.length) {
            userContent += `\n\n【错题重试联网检索参考】\n${refs.join('\n')}`;
        }

        return new Promise((resolve, reject) => {
            if (cfg.format === 'anthropic') {
                const anthropicBase = cfg.baseUrl.replace(/\/v1$/, '');
                const payload = {
                    model: cfg.model,
                    max_tokens: 2048,
                    system: systemPrompt,
                    messages: [{ role: 'user', content: userContent }]
                };
                GM_xmlhttpRequest({
                    method: 'POST',
                    url: `${anthropicBase}/v1/messages`,
                    headers: {
                        'Content-Type': 'application/json',
                        'x-api-key': cfg.apiKey,
                        'anthropic-version': '2023-06-01'
                    },
                    data: JSON.stringify(payload),
                    timeout: 45000,
                    onload: response => {
                        if (response.status < 200 || response.status >= 300) {
                            reject(mapAiHttpError(response.status, response.responseText));
                            return;
                        }
                        try {
                            const result = JSON.parse(response.responseText);
                            const text = Array.isArray(result.content)
                                ? result.content.filter(c => c && c.type === 'text').map(c => c.text || '').join('')
                                : '';
                            if (text.trim()) resolve(text.trim());
                            else reject('AI 响应内容为空。');
                        } catch (e) {
                            reject(`解析 AI 响应失败: ${e.message}`);
                        }
                    },
                    onerror: err => reject(`请求 AI API 网络错误: ${err.statusText || '未知错误'}`),
                    ontimeout: () => reject('请求 AI API 超时')
                });
                return;
            }

            const payload = {
                model: cfg.model,
                messages: [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: userContent }
                ],
                temperature: 0.2
            };
            if (cfg.baseUrl.includes('api.deepseek.com')) {
                payload.thinking = { type: 'disabled' };
            }
            GM_xmlhttpRequest({
                method: 'POST',
                url: `${cfg.baseUrl}/chat/completions`,
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${cfg.apiKey}` },
                data: JSON.stringify(payload),
                timeout: 45000,
                onload: response => {
                    if (response.status < 200 || response.status >= 300) {
                        reject(mapAiHttpError(response.status, response.responseText));
                        return;
                    }
                    try {
                        const result = JSON.parse(response.responseText);
                        if (result.choices && result.choices.length > 0) {
                            resolve(String(result.choices[0].message?.content || '').trim());
                        } else {
                            reject('AI 响应格式不正确。');
                        }
                    } catch (e) {
                        reject(`解析 AI 响应失败: ${e.message}`);
                    }
                },
                onerror: err => reject(`请求 AI API 网络错误: ${err.statusText || '未知错误'}`),
                ontimeout: () => reject('请求 AI API 超时')
            });
        });
    }


    // ===================================================================================
    // --- 页面逻辑处理 (Page-Specific Logic) ---
    // ===================================================================================

    /**
     * Handle course list page, compatible with video and article
     * @param {string} courseType - '专业课' or '公需课'.
     */
    function handleCourseListPage(courseType) {
        if (!isServiceActive) return;
        const expectedRoute = courseType === '公需课' ? '/publicdemand' : '/specialized';
        if (!window.location.hash.toLowerCase().includes(expectedRoute)) return;
        debugLog(`[Script] handleCourseListPage called for ${courseType}.`);

        // Handle public course tab switching first
        if (courseType === '公需课') {
            const publicTarget = GM_getValue('sclpa_public_target', 'video');
            const targetTabText = publicTarget === 'article' ? '文章资讯' : '视频课程';
            const targetTab = findElementByText('.radioTab > .radio-tab-tag', targetTabText);
            if (targetTab && !targetTab.classList.contains('radio-tab-tag-ed')) {
                debugLog(`[Script] Public Course: Target is ${targetTabText}, switching tab...`);
                clickElement(targetTab);
                schedulePublicCourseListAction(() => handleCourseListPage(courseType), 1000);
                return;
            }
        }

        const unfinishedTab = courseType === '公需课'
            ? getPublicCourseUnfinishedTab()
            : findElementByText('div.radio-tab-tag', '未完成');

        // Step 1: Click "未完成" tab if not already active
        // Removed `!unfinishedTabClicked` to ensure it keeps trying to click until active
        if (unfinishedTab && !isUnfinishedTabActive(unfinishedTab)) {
            debugLog('[Script] Course List: Found "未完成" tab and it is not active, clicking it...');
            clickElement(unfinishedTab);
            // Set unfinishedTabClicked to true only after a successful click attempt
            // This flag is reset by mainLoop when hash changes to a list page.
            unfinishedTabClicked = true;
            // After clicking, wait for the page to filter/load the unfinished list
            const continueAfterFilter = () => {
                debugLog('[Script] Course List: Waiting after clicking "未完成" tab, then re-evaluating...');
                handleCourseListPage(courseType);
            };
            if (courseType === '公需课') {
                schedulePublicCourseListAction(continueAfterFilter, 3000);
            } else {
                scriptSetTimeout(continueAfterFilter, 3000);
            }
            return; // Crucial to prevent immediate fall-through to course finding
        }

        // Step 2: If "未完成" tab is active, proceed to find and click the first unfinished course.
        // This block will only execute if the tab is truly active.
        if (unfinishedTab && isUnfinishedTabActive(unfinishedTab)) {
            const findAndEnterCourse = () => {
                if (!isServiceActive) return;
                if (!window.location.hash.toLowerCase().includes(expectedRoute)) return;
                if (Array.from(document.querySelectorAll('.el-loading-mask')).some(isElementVisible)) return;
                let targetCourseElement = Array.from(document.querySelectorAll('.play-card')).find(card =>
                    !card.querySelector('.el-icon-success') && !card.innerText.includes('已完成') &&
                    !(courseType === '公需课' && isBlockedPublicVideoCard(card))
                );

                if (!targetCourseElement) {
                    // Fallback for article cards if play-card not found (for public courses)
                    const allArticles = document.querySelectorAll('.information-card');
                    for (const article of allArticles) {
                        const statusTag = article.querySelector('.status');
                        if (statusTag && statusTag.innerText.trim() === '未完成') {
                            targetCourseElement = article;
                            break;
                        }
                    }
                }

                if (targetCourseElement) {
                    emptyCourseObservation = null;
                    if (courseType === '公需课') {
                        const publicTarget = GM_getValue('sclpa_public_target', 'video');
                        const activeCategory = getPublicCourseCategoryTabs().find(tab => tab.classList.contains('radio-tab-tag-ed'));
                        if (activeCategory) exhaustedPublicCourseCategories.delete(`${publicTarget}:${activeCategory.innerText.trim()}`);
                    }
                    debugLog(`[Script] ${courseType}: Found the first unfinished item, clicking to enter study...`);
                    const clickableElement = targetCourseElement.querySelector('.play-card-box-right-text') || targetCourseElement;
                    clickElement(clickableElement);
                } else {
                    const category = getPublicCourseCategoryTabs().find(tab => tab.classList.contains('radio-tab-tag-ed'))?.innerText.trim() || '';
                    const emptyKey = window.location.hash + '|' + courseType + '|' + GM_getValue('sclpa_public_target', 'video') + '|' + category;
                    if (emptyCourseObservation?.key !== emptyKey) {
                        emptyCourseObservation = { key: emptyKey, since: performance.now() };
                        return;
                    }
                    if (performance.now() - emptyCourseObservation.since < 4000) return;
                    debugLog('[Script] 未完成列表持续为空，继续检查后续分类或阶段。');
                    if (courseType === '公需课') {
                        const moved = moveToNextPublicCourseCategory();
                        if (!moved) {
                            const publicTarget = GM_getValue('sclpa_public_target', 'video');
                            if (publicTarget === 'video' && Object.values(videoLoadFailures).some(record => !record.professional && record.blocked)) {
                                pauseForVideoLoadFailures();
                                return;
                            }
                            advanceAllInOnePhaseIfExpected(publicTarget === 'article' ? 'public-article' : 'public-video');
                        }
                    } else {
                        advanceAllInOnePhaseIfExpected('specialized-video');
                    }
                }
            };
            if (courseType === '公需课') {
                schedulePublicCourseListAction(findAndEnterCourse, 1500);
            } else {
                scriptSetTimeout(findAndEnterCourse, 1500);
            }
        }
    }

    /**
     * Main handler for learning page
     */
    function handleLearningPage() {
        if (!isServiceActive) return;
        debugLog('[Script] handleLearningPage called.');
        if (/\/(?:openplayer|majorplayerpage)(?:[/?]|$)/i.test(window.location.hash) &&
            handleVideoLoading(document.querySelector('video'))) return;
        if (!isVideoSpeedEngineInitialized) {
            initializeEnhancedVideoSpeedEngine();
        }

        const directoryItems = document.querySelectorAll('.catalogue-item');

        if (directoryItems.length > 0) {
            handleMultiChapterCourse(directoryItems);
        } else {
            const video = document.querySelector('video');
            if (video) {
                handleSingleMediaCourse(video);
            } else if (/\/(?:imageandtext|articleplayerpage)(?:[/?]|$)/i.test(window.location.hash)) {
                handleArticleReadingPage();
            } else {
                // 视频页面异步挂载播放器；尚无 video 时应等待，不能按文章完成状态返回列表。
                debugLog('[Script] Waiting for video player to mount.');
            }
        }
    }

    /**
     * [FIXED] Handle multi-chapter courses (professional courses)
     * @param {NodeListOf<Element>} directoryItems
     */
    function handleMultiChapterCourse(directoryItems) {
        if (isChangingChapter) return;
        debugLog('[Script] handleMultiChapterCourse called.');
        const video = document.querySelector('video');

        // [FIX] Ensure video object exists before proceeding
        if (!video) {
            debugLog('[Script] Video element not found, waiting...');
            return;
        }

        // [FIX] Always set playbackRate and muted properties if video exists.
        // This ensures the speed is applied even if the video is currently paused.
        video.playbackRate = CONFIG.VIDEO_PLAYBACK_RATE;
        video.muted = true;

        // If video is playing, we've done our job for this cycle.
        if (!video.paused) {
            return;
        }

        // Logic to find the next unfinished chapter
        let nextChapter = null;
        for (const item of directoryItems) {
            if (!item.querySelector('.el-icon-success') && !isBlockedProfessionalChapter(item)) {
                nextChapter = item;
                break;
            }
        }

        if (nextChapter) {
            const isAlreadySelected = nextChapter.classList.contains('catalogue-item-ed');
            if (isAlreadySelected) { // If it's the correct chapter but paused
                debugLog('[Script] Current chapter is correct but video is paused, attempting to play.');
                video.play().catch(e => { console.error('[Script Error] Failed to play video:', e); });
            } else { // If we need to switch to the next chapter
                debugLog('[Script] Moving to next chapter:', nextChapter.innerText.trim());
                clickElement(nextChapter);
                isChangingChapter = true;
                scriptSetTimeout(() => { isChangingChapter = false; }, 4000); // Give time for chapter to load
            }
        } else {
            if (Array.from(directoryItems).some(item => !item.querySelector('.el-icon-success') && isBlockedProfessionalChapter(item))) {
                pauseForVideoLoadFailures();
                return;
            }
            // All chapters have the success icon. The main loop will now handle navigation via handleMajorPlayerPage.
            debugLog('[Script] All chapters appear to be complete. The main loop will verify and navigate.');
        }
    }


    /**
     * [FIXED] Handle single media courses (public courses)
     * @param {HTMLVideoElement} video
     */
    function handleSingleMediaCourse(video) {
        if (!video.dataset.singleVidControlled) {
            video.addEventListener('ended', () => {
                if (isServiceActive && hasConfirmedPublicVideoCompletion()) {
                    safeNavigateAfterCourseCompletion();
                }
            });
            video.dataset.singleVidControlled = 'true';
            debugLog('[Script] Added "ended" event listener for single media course.');
        }

        // [FIX] Always set playbackRate and muted properties.
        video.playbackRate = CONFIG.VIDEO_PLAYBACK_RATE;
        video.muted = true;

        if (video.ended) {
            // 平台在 ended 后异步保存学习记录；播放器结束不等于记录已保存。
            if (hasConfirmedPublicVideoCompletion()) safeNavigateAfterCourseCompletion();
            return;
        }
        if (video.paused) {
            debugLog('[Script] Single media video paused, attempting to play.');
            video.play().catch(e => { console.error('[Script Error] Failed to play single media video:', e); });
        }
    }

    function hasConfirmedPublicVideoCompletion() {
        const activeItem = document.querySelector('.open-player-right-content .video-list-item.active');
        if (!activeItem) return false;
        const status = activeItem.querySelector('.list-item-status')?.innerText.trim();
        const completedIcon = activeItem.querySelector('use');
        const iconName = completedIcon?.getAttribute('xlink:href') || completedIcon?.getAttribute('href');
        return status === '待考试' || status === '完成' || status === '已完成' || iconName === '#icon-wancheng';
    }

    function readVideoLoadFailures() {
        try {
            const stored = JSON.parse(sessionStorage.getItem(VIDEO_LOAD_FAILURES_KEY) || '{}');
            if (stored && typeof stored === 'object' && !Array.isArray(stored)) return stored;
        } catch (error) { /* 浏览器禁用会话存储时，仅保留当前页面的重试记录。 */ }
        return {};
    }

    function saveVideoLoadFailures() {
        try {
            sessionStorage.setItem(VIDEO_LOAD_FAILURES_KEY, JSON.stringify(videoLoadFailures));
            return true;
        } catch (error) { return false; }
    }

    function resetVideoLoadFailures() {
        videoLoadFailures = {};
        videoLoadingState = null;
        saveVideoLoadFailures();
    }

    function publicVideoTitle(element) {
        return (element?.querySelector('.title')?.textContent || element?.textContent || '').replace(/\s+/g, '').trim();
    }

    function isBlockedPublicVideoTitle(title) {
        return Boolean(title && Object.values(videoLoadFailures).some(record => !record.professional && record.blocked && record.title === title));
    }

    function isBlockedPublicVideoCard(card) {
        if (GM_getValue('sclpa_public_target', 'video') !== 'video') return false;
        const text = card.textContent.replace(/\s+/g, '');
        return Object.values(videoLoadFailures).some(record => !record.professional && record.blocked && record.title && text.includes(record.title));
    }

    function professionalChapterKey(item) {
        // 仅在当前课程目录内关联章节，不保存学习者或接口参数。
        const titles = Array.from(document.querySelectorAll('.catalogue-item')).map(publicVideoTitle);
        return `professional:${JSON.stringify(titles)}:${publicVideoTitle(item)}`;
    }

    function isBlockedProfessionalChapter(item) {
        return Boolean(videoLoadFailures[professionalChapterKey(item)]?.blocked);
    }

    function pauseForVideoLoadFailures() {
        notifyBackgroundException('video-stopped');
        setRuntimeServiceActive(false);
        const status = document.getElementById('status-text');
        if (status) status.textContent = '加载失败课程仍未完成；启动服务可重新尝试';
        const button = document.getElementById('service-toggle-btn');
        if (button) {
            button.textContent = '▶️ 启动服务';
            button.className = 'panel-btn service-btn-paused';
        }
        document.getElementById('status-dot')?.classList.remove('active');
    }

    function reconcileVideoLoadingIndicator(video, previousTime) {
        if (!video || video.error || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
        const quality = video.getVideoPlaybackQuality?.();
        const hasDecodedFrame = quality && quality.totalVideoFrames > quality.droppedVideoFrames;
        if (!hasDecodedFrame && Math.abs(video.currentTime - previousTime) <= 0.05) return;
        const component = video.closest('.video-box')?.__vue__;
        if (component?.$options?.name !== 'videoPlayer' || !component.loadLoading ||
            component.loadError || component.slideVerifyShow || component.toSeeEl) return;
        if (!component.playerEl?.el()?.contains(video)) return;
        // 网站仅在 loadedmetadata 回调中关闭遮罩；已解码/播放的视频不能继续被旧加载状态遮住。
        component.loadLoading = false;
        debugLog('[Script] 视频已经可播放，校正网站残留的加载遮罩。');
    }

    // 只恢复实际加载停滞；不修改学习进度、不把失败课程标记为完成。
    function handleVideoLoading(video) {
        const params = new URLSearchParams(window.location.hash.split('?')[1] || '');
        const professional = /\/majorplayerpage(?:[/?]|$)/i.test(window.location.hash);
        if (professional && isChangingChapter) return true;
        const activeItem = document.querySelector(professional ? '.catalogue-item-ed' : '.open-player-right-content .video-list-item.active');
        const title = activeItem ? publicVideoTitle(activeItem) : '';
        const courseId = params.get('courseContId');
        const key = professional ? (activeItem ? professionalChapterKey(activeItem) : 'professional:player-mount') : courseId ? `course:${courseId}` : title ? `title:${title}` : 'public:player-mount';
        if (!key) return false;
        const now = performance.now();
        const time = video?.currentTime || 0;
        if (!videoLoadingState || videoLoadingState.key !== key) {
            videoLoadingState = { key, lastTime: time, lastProgressAt: now };
        }
        const state = videoLoadingState;
        const pendingRequest = Array.from(document.querySelectorAll('.el-loading-mask')).some(isElementVisible);
        if (!pendingRequest) reconcileVideoLoadingIndicator(video, state.lastTime);
        if (!pendingRequest && video?.ended) return false;
        if (!pendingRequest && video && !video.error &&
            (Math.abs(time - state.lastTime) > 0.05 || (video.paused && video.readyState >= 3))) {
            state.lastTime = time;
            state.lastProgressAt = now;
            return false;
        }
        state.lastTime = time;
        if (now - state.lastProgressAt < VIDEO_LOAD_TIMEOUT_MS) return false;
        const record = videoLoadFailures[key] || { retries: 0, title, professional, blocked: false };
        if (title) record.title = title;
        videoLoadFailures[key] = record;
        state.lastProgressAt = now;
        if (record.retries < VIDEO_LOAD_MAX_RETRIES) {
            if (record.retries === 0) notifyBackgroundException('video-stalled');
            record.retries++;
            const persisted = saveVideoLoadFailures();
            console.warn(`[Script] 视频加载超时，恢复尝试 ${record.retries}/${VIDEO_LOAD_MAX_RETRIES}。`);
            if (persisted && (!video || pendingRequest || record.retries === VIDEO_LOAD_MAX_RETRIES)) {
                window.location.reload();
            } else if (video) {
                video.load();
                video.play().catch(() => {});
            }
            return true;
        }
        record.blocked = true;
        saveVideoLoadFailures();
        notifyBackgroundException('video-skipped');
        console.warn('[Script] 此视频重试后仍加载失败，本轮暂时跳过，保留未完成状态。');
        if (professional) {
            const nextChapter = Array.from(document.querySelectorAll('.catalogue-item')).find(item =>
                !item.classList.contains('catalogue-item-ed') && !item.querySelector('.el-icon-success') && !isBlockedProfessionalChapter(item));
            videoLoadingState = null;
            if (nextChapter) {
                clickElement(nextChapter);
                isChangingChapter = true;
                scriptSetTimeout(() => { isChangingChapter = false; }, 4000);
            } else pauseForVideoLoadFailures();
            return true;
        }
        const next = Array.from(document.querySelectorAll('.open-player-right-content .video-list-item')).find(item => {
            const status = item.querySelector('.list-item-status')?.textContent.trim() || '';
            const icon = item.querySelector('use');
            const completedIcon = (icon?.getAttribute('xlink:href') || icon?.getAttribute('href')) === '#icon-wancheng';
            return !item.classList.contains('active') && !/待考试|完成|合格/.test(status) && !completedIcon &&
                !isBlockedPublicVideoTitle(publicVideoTitle(item));
        });
        videoLoadingState = null;
        if (next) clickElement(next);
        else if (record.title) safeNavigateBackToList();
        else pauseForVideoLoadFailures();
        const status = document.getElementById('status-text');
        if (isServiceActive && status) status.textContent = '运行中（有加载失败视频暂时跳过；重启服务可重试）';
        return true;
    }

    /**
     * Handle article reading page
     */
    function handleArticleReadingPage() {
        if (!/\/(?:imageandtext|articleplayerpage)(?:[/?]|$)/i.test(window.location.hash)) return;
        debugLog('[Script] handleArticleReadingPage called.');
        const progressLabel = document.querySelector('.action-btn .label');
        const info = document.querySelector('.image-and-text')?.__vue__?.ImageAndTextInfo;
        const confirmed = info ? Boolean(info.isWanCheng || info.isTongGuo)
            : Boolean(progressLabel && /^(待考试|已完成|完成)$/.test(progressLabel.innerText.trim()));
        if (confirmed) {
            debugLog('[Script] Article study completed, preparing to return to list.');
            safeNavigateAfterCourseCompletion();
        } else {
            debugLog('[Script] Article progress not yet 100% or "待考试".');
        }
    }

    /**
     * Handle exam page (where the actual questions are displayed)
     * Automatically copies question to AI helper and processes the AI answer.
     */
    function handleExamPage() {
        if (!isServiceActive) return; // Only run if service is active
        debugLog('[Script] handleExamPage called.');

        currentNavContext = GM_getValue('sclpa_nav_context', ''); // Ensure context is fresh
        if (currentNavContext === 'course') {
            debugLog('[Script] Current navigation context is "course". Ignoring exam automation and navigating back to course list.');
            safeNavigateBackToList();
            return;
        }

        if (isSubmittingExam) {
            debugLog('[Script] Exam submission in progress, deferring AI processing.');
            return;
        }

        if (!document.getElementById('ai-helper-panel')) {
            createManualAiHelper();
            scriptSetTimeout(() => {
                triggerAiQuestionAndProcessAnswer();
            }, 500);
        } else {
            triggerAiQuestionAndProcessAnswer();
        }
    }

    /**
     * Gathers all questions and options from the current exam page,
     * sends them to AI, and waits for the response to select answers.
     */
    async function triggerAiQuestionAndProcessAnswer() {
        const examinationItems = document.querySelectorAll('.examination-body-item');

        if (examinationItems.length === 0) {
            debugLog('[Script] No examination items found. Cannot trigger AI.');
            return;
        }

        // 纠错复核视图（含错题标记）不是作答页面，不自动作答。
        const visibleReviewState = Array.from(document.querySelectorAll('.examination-body-item .details-state'))
            .find(element => element.offsetParent !== null);
        if (visibleReviewState) {
            questionBank.review();
            debugLog('[Script] Current view is the correction review page, skipping auto answering.');
            return;
        }

        let fullQuestionBatchContent = '';
        examinationItems.forEach(item => {
            fullQuestionBatchContent += item.innerText.trim() + '\n\n'; // Concatenate all questions
        });

        // Only process if the batch of questions has changed and AI answer is not pending
        if (!fullQuestionBatchContent || fullQuestionBatchContent === currentQuestionBatchText || isAiAnswerPending) {
            if (isAiAnswerPending) {
                debugLog('[Script] AI answer already pending for current question batch, skipping new query.');
            } else if (fullQuestionBatchContent === currentQuestionBatchText) {
                debugLog('[Script] Question batch content has not changed, skipping AI query.');
            }
            return;
        }

        // 自动重试轮次：若本页所有题目都有记忆答案，直接作答，不再请求 AI。
        {
            const items = Array.from(examinationItems);
            const rememberedAnswers = items.map(item => getPreferredAnswerForItem(item));
            if (rememberedAnswers.length > 0 && rememberedAnswers.every(answer => answer)) {
                debugLog('[Script] Using remembered answers to answer current page directly (auto retry round).');
                currentQuestionBatchText = fullQuestionBatchContent;
                if (!parseAndSelectAllAnswers('')) return;
                examInvalidAnswerAttempts = 0;
                const answerRoute = window.location.hash;
                scriptSetTimeout(() => {
                    if (isCurrentAnswerBatch(answerRoute, fullQuestionBatchContent)) {
                        handleNextQuestionOrSubmitExam();
                    }
                }, 1000);
                return;
            }
        }

        const aiHelperTextarea = document.getElementById('ai-helper-textarea');
        const aiHelperResultDiv = document.getElementById('ai-helper-result');

        currentQuestionBatchText = fullQuestionBatchContent; // Update current batch text
        const unansweredItems = Array.from(examinationItems).filter(item => !getPreferredAnswerForItem(item));
        if (getAnswerChannelMode() === 'bank_only' && unansweredItems.length > 0) {
            const msg = `仅题库模式：本页有 ${unansweredItems.length} 题未命中本地题库，已暂停自动交卷`;
            if (aiHelperResultDiv) aiHelperResultDiv.textContent = msg;
            showAutomationNotice(msg);
            return;
        }
        const promptText = unansweredItems.map(item => item.innerText.trim()).join('\n\n') + '\n请保留以上原题号输出答案。' + buildRetryHistoryContext(unansweredItems);
        if (aiHelperTextarea) aiHelperTextarea.value = promptText;
        if (aiHelperResultDiv) aiHelperResultDiv.textContent = '正在向AI发送请求...';
        debugLog('[Script] Direct AI query triggered for exam batch...');

        isAiAnswerPending = true;

        const answerRoute = window.location.hash;
        const answerGeneration = ++aiBatchGeneration;

        askAiForAnswer(promptText).then(answerText => {
            if (!isServiceActive || answerGeneration !== aiBatchGeneration || !isCurrentAnswerBatch(answerRoute, fullQuestionBatchContent)) {
                if (answerGeneration === aiBatchGeneration) isAiAnswerPending = false;
                return;
            }
            isAiAnswerPending = false;
            const trimmed = String(answerText || '').trim();
            if (aiHelperResultDiv) aiHelperResultDiv.textContent = trimmed;
            if (!trimmed || /错误|失败|超时|未配置|请先.*(?:设置|填写|配置)/.test(trimmed)) {
                examInvalidAnswerAttempts++;
                if (examInvalidAnswerAttempts >= 3) {
                    showAutomationNotice(`AI 连续 3 次答题异常，本轮跳过当前试卷，继续下一场。`);
                    recordFailedExamAndContinue('AI 连续 3 次请求异常');
                } else {
                    currentQuestionBatchText = '';
                    showAutomationNotice(`AI 答题异常，正在进行第 ${examInvalidAnswerAttempts}/3 次重试...`);
                }
                return;
            }
            debugLog('[Script] AI response received:', trimmed);
            if (!parseAndSelectAllAnswers(trimmed)) return;
            examInvalidAnswerAttempts = 0;

            scriptSetTimeout(() => {
                if (isCurrentAnswerBatch(answerRoute, fullQuestionBatchContent)) {
                    handleNextQuestionOrSubmitExam();
                }
            }, 1000);
        }).catch(err => {
            if (answerGeneration === aiBatchGeneration) isAiAnswerPending = false;
            if (!isServiceActive || answerGeneration !== aiBatchGeneration) return;
            const errStr = String(err || 'AI 请求失败');
            if (aiHelperResultDiv) aiHelperResultDiv.textContent = errStr;
            examInvalidAnswerAttempts++;
            if (examInvalidAnswerAttempts >= 3) {
                showAutomationNotice(`AI 连续 3 次请求失败（${errStr}），本轮跳过当前试卷，继续下一场。`);
                recordFailedExamAndContinue('AI 连续 3 次请求失败');
            } else {
                currentQuestionBatchText = '';
                showAutomationNotice(`AI 请求失败（${errStr}），正在第 ${examInvalidAnswerAttempts}/3 次重试...`);
            }
        });
    }


    function isCurrentAnswerBatch(route, batch) {
        if (window.location.hash !== route || currentQuestionBatchText !== batch) return false;
        const current = Array.from(document.querySelectorAll('.examination-body-item'))
            .map(item => item.innerText.trim() + '\n\n').join('');
        return current === batch;
    }

    /**
     * 为单个题目按答案字母（如 "ABC"）点击对应选项。
     * 同时记录本轮作答的答案组合，用于没有纠错复核页时回传 AI 修正。
     */
    function optionMatchesLetter(optionText, letter) {
        return new RegExp('^' + letter + '\\s*[.．、:：)）\\s]').test(String(optionText || '').trim());
    }

    function selectAnswersForItem(item, answerLetters) {
        for (const letter of String(answerLetters || '')) {
            const optionText = `${letter}.`;
            // Find options specific to this question item
            const optionElement = Array.from(item.querySelectorAll('.examination-check-item')).find(el =>
                optionMatchesLetter(el.innerText, letter)
            );

            if (optionElement) {
                debugLog(`[Script] Selecting option: ${letter}`);
                clickElement(optionElement);
            } else {
                console.warn(`[Script] Option '${letter}' not found using text '${optionText}'.`);
            }
        }

        const answerText = String(answerLetters || '').toUpperCase();
        if (!answerText) return;
        const title = getNormalizedQuestionTitle(item) || item.querySelector('.examination-body-title')?.innerText.trim() || '';
        if (!title) return;
        const headerText = item.querySelector('.examination-body-title')?.innerText || '';
        const type = /多选/.test(headerText) ? 'multiple' : /单选/.test(headerText) ? 'single' : 'unknown';
        const options = Array.from(item.querySelectorAll('.examination-check-item'))
            .map(option => option.innerText.trim())
            .filter(Boolean);
        lastAttemptData.set(title, { answer: answerText, options, title, type });
        questionBank.attempt(item);
    }

    /**
     * Parses the AI response and automatically selects the corresponding options for all questions on the exam page.
     * 重试轮次中，记忆答案优先于 AI 新答案，避免已确认答对的题被 AI 改错。
     * @param {string} aiResponse - The raw response string from the AI (e.g., "1.A\n2.BC\n3.D").
     */
    function parseAndSelectAllAnswers(aiResponse) {
        const answers = parseAnswersToMap(aiResponse);
        const items = Array.from(document.querySelectorAll('.examination-body-item'));
        if (items.length === 1 && answers.size === 0 && aiResponse) {
            const title0 = items[0].querySelector('.examination-body-title')?.innerText.trim() || '';
            const num0 = title0.match(/^(\d+)\s*[、.．:：)）]/)?.[1];
            const cleaned = String(aiResponse).replace(/[*`]/g, '').trim();
            const m = cleaned.match(/^(?:答案[:：\s]*)?([A-Za-z](?:[\s,，、]*[A-Za-z])*)/);
            if (num0 && m) {
                answers.set(Number(num0), m[1].replace(/[^A-Za-z]/g, '').toUpperCase());
            }
        }
        const selections = [];
        for (const item of items) {
            const title = item.querySelector('.examination-body-title')?.innerText.trim() || '';
            const number = title.match(/^(\d+)\s*[、.．:：)）]/)?.[1];
            const answer = canonicalAnswer(getPreferredAnswerForItem(item) || answers.get(Number(number)) || '');
            const options = Array.from(item.querySelectorAll('.examination-check-item')).map(option => option.innerText.trim());
            const question = { title: getNormalizedQuestionTitle(item), options };
            if (!number || !answer || [...answer].some(letter => !options.some(text => optionMatchesLetter(text, letter))) || isConfirmedWrongAnswer(question, answer)) {
                const reason = !number
                    ? '未识别到题号'
                    : !answer
                        ? '答案为空'
                        : isConfirmedWrongAnswer(question, answer)
                            ? `重复已确认错答「${answer}」`
                            : `选项「${answer}」不在可选范围`;
                const snippet = String(aiResponse || '').replace(/\s+/g, ' ').trim().slice(0, 60);
                examInvalidAnswerAttempts++;
                if (examInvalidAnswerAttempts >= 3) {
                    showAutomationNotice(`连续 3 次${reason}，本轮跳过当前试卷，继续下一场。`);
                    recordFailedExamAndContinue(`连续3次${reason}`);
                } else {
                    currentQuestionBatchText = '';
                    showAutomationNotice(`AI 答题受阻（${reason}，${examInvalidAnswerAttempts}/3），将自动重试（${snippet || '无'}）`);
                }
                return false;
            }
            selections.push([item, answer]);
        }
        if (!selections.length) return false;
        selections.forEach(([item, answer]) => selectAnswersForItem(item, answer));
        questionBank.flush();
        return true;
    }

    /**
     * Handles navigation after answering a question: either to the next question or submits the exam.
     */
    function handleNextQuestionOrSubmitExam() {
        if (!window.location.hash.toLowerCase().includes('/examination')) return;
        if (!isServiceActive || isSubmittingExam) {
            debugLog('[Script] Service inactive or exam submission in progress, deferring next step.');
            return;
        }
        debugLog('[Script] handleNextQuestionOrSubmitExam called.');

        // First, try to find the "下一题" button
        const nextQuestionButton = findElementByText('button span', '下一题');

        if (nextQuestionButton) {
            debugLog('[Script] Found "下一题" button, clicking it...');
            clickElement(nextQuestionButton.closest('button'));
            // After clicking "下一题", the page should load the next question batch.
            // mainLoop will detect hash change and re-trigger handleExamPage,
            // or if on the same hash but content changed, triggerAiQuestionAndProcessAnswer will detect new questions.
            // Reset question batch text to ensure new questions are processed
            currentQuestionBatchText = '';
        } else {
            // If "下一题" not found, try to find "提交试卷"
            const submitExamButton = findElementByText('button.submit-btn span', '提交试卷');

            if (submitExamButton) {
                debugLog('[Script] "下一题" not found. Found "提交试卷" button, clicking it...');
                isSubmittingExam = true;
                clickElement(submitExamButton.closest('button'));

                const submittedRoute = window.location.hash;
                const submittedGeneration = aiBatchGeneration;
                let resultChecks = 0;
                const resultDeadline = performance.now() + 15000;
                const resultCheckTimer = scriptSetInterval(() => {
                    if (!isServiceActive || window.location.hash !== submittedRoute || aiBatchGeneration !== submittedGeneration) {
                        scriptClearInterval(resultCheckTimer);
                        if (aiBatchGeneration === submittedGeneration) isSubmittingExam = false;
                        return;
                    }
                    if (hasFailedExamResult()) {
                        scriptClearInterval(resultCheckTimer);
                        handleFailedExamResult();
                        return;
                    }

                    // 若结果提示已出现但并非“未通过”，视为通过：确认完成、重置重试状态并自动返回列表继续下一场。
                    const resultTip = document.querySelector('.result-tip-content');
                    if (resultTip && isElementVisible(resultTip) && !resultTipTextIsFailure(resultTip.innerText) &&
                        /考试通过|考试合格|成绩合格|通过考试|及格/.test(resultTip.innerText)) {
                        scriptClearInterval(resultCheckTimer);
                        isSubmittingExam = false;
                        resetExamRetryState('检测到考试通过结果');
                        debugLog('[Script] 检测到考试通过结果，自动返回考试列表继续下一场考试。');
                        proceedAfterExamPassed();
                        return;
                    }

                    resultChecks++;
                    if (resultChecks >= 30 || performance.now() >= resultDeadline) {
                        scriptClearInterval(resultCheckTimer);
                        isSubmittingExam = false;
                        notifyBackgroundException('exam-unknown');
                        showAutomationNotice('未能确认考试结果，已停止自动跳转，请核对平台结果。');
                        resetExamRetryState('结果未知，等待人工确认');
                    }
                }, 500);
            } else {
                debugLog('[Script] Neither "下一题" nor "提交试卷" button found. Check page state or selectors.');
            }
        }
    }


    /**
     * Handle exam list page (e.g., #/onlineExam or #/openOnlineExam)
     * This function will find and click the "待考试" tab if it's not already active,
     * then find and click the "开始考试" button for the first pending exam.
     */
    function hasConfirmedEmptyExamList() {
        return Array.from(document.querySelectorAll('.el-table__empty-text, .el-empty__description, .no-data, .empty-data'))
            .some(element => isElementVisible(element) && /暂无数据|暂无.*考试|没有.*考试/.test(element.innerText));
    }

    function handleExamListPage() {
        if (!isServiceActive) return;
        debugLog('[Script] handleExamListPage called.');

        const currentHash = window.location.hash.toLowerCase();
        if (!/\/(?:onlineexam|openonlineexam)(?:[/?]|$)/.test(currentHash)) return;
        if (Array.from(document.querySelectorAll('.el-loading-mask')).some(isElementVisible)) return;
        currentNavContext = GM_getValue('sclpa_nav_context', '');
        // 记录当前所在考试列表，考后自动返回用（专业课优先，公需课其次）。
        currentExamListRoute = currentHash.includes('/openonlineexam')
            ? 'https://zyys.ihehang.com/#/openOnlineExam'
            : 'https://zyys.ihehang.com/#/onlineExam';

        // If the context is 'course', we should not be automating exams. Navigate back.
        if (currentNavContext === 'course') {
            debugLog('[Script] Current navigation context is "course". Ignoring exam automation and navigating back to course list.');
            safeNavigateBackToList();
            return;
        }

        const pendingExamTab = findElementByText('div.radio-tab-tag', '待考试');

        if (pendingExamTab && !isUnfinishedTabActive(pendingExamTab)) {
            debugLog('[Script] Found "待考试" tab, clicking it...');
            clickElement(pendingExamTab);
            // After clicking, wait for the content to load, then re-evaluate
            scriptSetTimeout(() => {
                handleExamListPage();
            }, 2500);
            return;
        } else if (pendingExamTab && isUnfinishedTabActive(pendingExamTab)) {
            // Check for "暂无数据" if on professional exam page
            if (currentHash.includes('/onlineexam')) {
                const emptyDataText = document.querySelector('.el-table__empty-text');
                if (emptyDataText && isElementVisible(emptyDataText) && emptyDataText.innerText.includes('暂无数据')) {
                    debugLog('[Script] Professional Exam List: Detected "暂无数据". Switching to Public Exam List.');
                    if (advanceAllInOnePhaseIfExpected('specialized-exam')) return;
                    window.location.href = 'https://zyys.ihehang.com/#/openOnlineExam';
                    return; // Exit after navigation
                }
            }

            // If not "暂无数据" or on public exam page, attempt to start exam
            debugLog('[Script] "待考试" tab is active. Attempting to find "开始考试" button...');
            attemptClickStartExamButton();
        } else {
            // 标签未挂载时不能认定列表为空。
            if (!hasConfirmedEmptyExamList()) return;
            if (handleAllInOneExamPhaseExhausted()) return;
            notifyExamBatchFinished();
        }
    }

    /**
     * 获取“开始考试”按钮所在行/卡片的文本，作为识别具体场次的签名。
     */
    function getExamRowSignature(button) {
        if (!button) return '';
        const row = button.closest('tr') || button.closest('.el-card') || button.closest('li') || button.parentElement;
        return row ? row.innerText.trim() : '';
    }

    /**
     * Attempts to find and click the "开始考试" button for the first available exam.
     * 跳过已重试耗尽的场次；找不到可开始的考试时提示批次完成。
     */
    function attemptClickStartExamButton() {
        // 非重试链中点击“开始考试”属于全新考试，清理可能残留的重试记忆。
        if (!examRetryChainActive) {
            resetExamRetryState('开始新的考试');
        }

        const startExamButtons = Array.from(document.querySelectorAll('button span'))
            .filter(span => span.innerText.trim() === '开始考试')
            .map(span => span.closest('button'))
            .filter(button => button);

        // 已重试耗尽的场次若已不在当前列表（平台要求重新学习等），移除标记，之后重现时仍可作答。
        const currentSignatures = new Set(startExamButtons.map(button => getExamRowSignature(button)).filter(Boolean));
        for (const signature of Array.from(exhaustedExamSignatures)) {
            if (!currentSignatures.has(signature)) exhaustedExamSignatures.delete(signature);
        }

        let targetButton = null;
        for (const button of startExamButtons) {
            const signature = getExamRowSignature(button);
            if (signature && exhaustedExamSignatures.has(signature)) continue;
            targetButton = button;
            break;
        }

        if (targetButton) {
            debugLog('[Script] Found "开始考试" button, clicking it...');
            lastStartedExamSignature = getExamRowSignature(targetButton);
            questionBank.start(targetButton);
            examSummaryNotified = false; // 新一批开始，重置“全部完成”提示标记
            clickElement(targetButton);
        } else if (startExamButtons.length > 0) {
            debugLog('[Script] 待考试列表中其余场次均已重试耗尽，停止自动考试并提示。');
            if (handleAllInOneExamPhaseExhausted()) return;
            notifyExamBatchFinished();
        } else {
            debugLog('[Script] "开始考试" button not found on the page.');
            if (!hasConfirmedEmptyExamList()) return;
            if (handleAllInOneExamPhaseExhausted()) return;
            notifyExamBatchFinished();
        }
    }


    /**
     * Handle generic popups, including the "前往考试" popup after course completion.
     */
    function handleGenericPopups() {
        if (!isServiceActive || isPopupBeingHandled) return;
        debugLog('[Script] handleGenericPopups called.');

        if (hasFailedExamResult()) {
            handleFailedExamResult();
            return;
        }

        const currentHash = window.location.hash.toLowerCase(); // Get current hash here
        const visibleMessageBox = Array.from(document.querySelectorAll('.el-message-box')).find(isElementVisible);
        const examCompletionPopupMessage = visibleMessageBox?.querySelector('.el-message-box__message p');
        const popupButtons = visibleMessageBox ? Array.from(visibleMessageBox.querySelectorAll('button')).filter(isElementVisible) : [];
        const goToExamBtnInPopup = popupButtons.find(button => button.innerText.trim() === '前往考试');
        const cancelBtnInPopup = popupButtons.find(button => button.innerText.trim() === '取消');

        if (examCompletionPopupMessage && examCompletionPopupMessage.innerText.includes('恭喜您已经完成所有课程学习') && goToExamBtnInPopup && cancelBtnInPopup) {
            // If on major player page, the new dedicated handler will manage this popup.
            if (currentHash.includes('/majorplayerpage')) {
                return;
            }

            currentNavContext = GM_getValue('sclpa_nav_context', '');
            // Only handle this popup for course completion context on non-majorPlayerPage
            if (currentNavContext === 'course') {
                debugLog('[Script] Detected "恭喜您" completion popup on non-majorPlayerPage. Clicking "取消".');
                isPopupBeingHandled = true;
                clickElement(cancelBtnInPopup);
                // 关闭仍可见的旧提示不代表新课程完成；视频必须确实结束才能返回列表。
                const canLeaveCurrentCourse = /\/(?:imageandtext|articleplayerpage)(?:[/?]|$)/i.test(currentHash) ||
                    (currentHash.includes('/openplayer') && document.querySelector('video')?.ended);
                if (canLeaveCurrentCourse) safeNavigateAfterCourseCompletion();
                scriptSetTimeout(() => { isPopupBeingHandled = false; }, 1000); // Reset flag after delay
                return;
            }
        }

        const visibleDialogButtons = Array.from(document.querySelectorAll('.el-message-box, .el-dialog'))
            .filter(isElementVisible)
            .flatMap(dialog => Array.from(dialog.querySelectorAll('button')).filter(isElementVisible));
        const genericBtn = visibleDialogButtons.find(button => button.innerText.trim() === '确定') ||
            visibleDialogButtons.find(button => button.innerText.trim() === '进入下一节学习');
        if (genericBtn) {
            debugLog(`[Script] Detected generic popup button: ${genericBtn.innerText.trim()}. Clicking it.`);
            isPopupBeingHandled = true;
            clickElement(genericBtn);
            scriptSetTimeout(() => { isPopupBeingHandled = false; }, 2500);
        }
    }


    // ===================================================================================
    // --- 核心自动化 (Core Automation) ---
    // ===================================================================================

    /**
     * [动态倍速应用器] 立即将当前配置的倍速应用到所有视频
     * 允许在不重新加载页面的情况下动态调整倍速
     */
    function applyCurrentVideoSpeed() {
        const targetRate = GM_getValue('sclpa_playback_rate', 6.0);

        CONFIG.VIDEO_PLAYBACK_RATE = targetRate;
        currentPlaybackRate = targetRate;

        function applyToVideo(video) {
            if (!video || video.nodeType !== Node.ELEMENT_NODE) return;

            const currentRate = video.playbackRate;
            if (Math.abs(currentRate - targetRate) > 0.01) {
                try {
                    video.playbackRate = targetRate;
                    debugLog(`[Script] 动态应用倍速: ${targetRate}x (从 ${currentRate}x 调整)`);
                } catch (e) {
                    console.warn('[Script] 应用倍速失败:', e);
                }
            }
        }

        document.querySelectorAll('video').forEach(video => applyToVideo(video));

        try {
            document.querySelectorAll('iframe').forEach(iframe => {
                iframe.contentDocument?.querySelectorAll('video').forEach(video => applyToVideo(video));
            });
        } catch (e) {
        }

        document.querySelectorAll('*').forEach(el => {
            if (el.shadowRoot) {
                el.shadowRoot.querySelectorAll('video').forEach(video => applyToVideo(video));
            }
        });

        if (refreshVideoSpeedEngine) {
            refreshVideoSpeedEngine();
        }

        const speedDisplay = document.getElementById('speed-display');
        if (speedDisplay) {
            speedDisplay.textContent = `${targetRate}x`;
        }

        debugLog(`[Script] 动态倍速应用完成: ${targetRate}x`);
    }

    /**
     * 标准 HTML5 视频倍速引擎。
     * 使用加载/播放事件、播放器实例级倍速保护和 MutationObserver 覆盖 SPA 重新挂载视频的场景；
     * 不篡改浏览器原生属性描述符或页面计时器。
     */
    function initializeEnhancedVideoSpeedEngine() {
        if (!isServiceActive) return;
        if (isVideoSpeedEngineInitialized && refreshVideoSpeedEngine) { refreshVideoSpeedEngine(); return; }
        const videos = new Map();
        const roots = new Map();
        const frames = new Map();
        let scanTimer = null;
        let disposed = false;
        const stats = { videos: 0, roots: 0, frames: 0, scans: 0 };
        window.__sclpaVideoRuntime = stats;
        function updateStats() { stats.videos = videos.size; stats.roots = roots.size; stats.frames = frames.size; }
        function connectedDocument(owner) {
            try {
                while (owner !== document) {
                    const frame = owner.defaultView?.frameElement;
                    if (!frame?.isConnected) return false;
                    owner = frame.ownerDocument;
                }
                return true;
            } catch (_) { return false; }
        }
        function attached(video) {
            if (!video.isConnected) return false;
            return connectedDocument(video.ownerDocument);
        }
        function apply(video) {
            if (!isServiceActive || !attached(video)) return;
            const rate = CONFIG.VIDEO_PLAYBACK_RATE;
            try {
                if (Math.abs(video.defaultPlaybackRate - rate) > 0.01) video.defaultPlaybackRate = rate;
                if (Math.abs(video.playbackRate - rate) > 0.01) video.playbackRate = rate;
            } catch (_) {}
        }
        function watch(video) {
            if (videos.has(video) || !attached(video)) return;
            let timer = null;
            const original = Object.getOwnPropertyDescriptor(video, 'playbackRate');
            const native = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'playbackRate');
            const get = native?.get ? function() { return native.get.call(this); } : null;
            if (get && native.set) {
                try {
                    Object.defineProperty(video, 'playbackRate', { configurable: true, get,
                        set(value) {
                            const target = isServiceActive ? CONFIG.VIDEO_PLAYBACK_RATE : value;
                            if (Math.abs(native.get.call(this) - target) > 0.01) native.set.call(this, target);
                        }
                    });
                } catch (_) {}
            }
            const reapply = () => {
                if (!isServiceActive || timer !== null || disposed) return;
                timer = scriptSetTimeout(() => { timer = null; apply(video); }, 100);
            };
            for (const event of ['loadedmetadata', 'canplay', 'playing', 'ratechange']) video.addEventListener(event, reapply);
            installBackgroundPlaybackGuard(video, reapply);
            videos.set(video, () => {
                if (timer !== null) scriptClearTimeout(timer);
                for (const event of ['loadedmetadata', 'canplay', 'playing', 'ratechange']) video.removeEventListener(event, reapply);
                backgroundPlaybackGuards.get(video)?.();
                backgroundPlaybackGuards.delete(video);
                if (get && Object.getOwnPropertyDescriptor(video, 'playbackRate')?.get === get) {
                    try { if (original) Object.defineProperty(video, 'playbackRate', original); else delete video.playbackRate; } catch (_) {}
                }
            });
            apply(video);
        }
        function queueScan() {
            if (scanTimer !== null || disposed || !isServiceActive) return;
            scanTimer = scriptSetTimeout(() => { scanTimer = null; scan(); }, 100);
        }
        function relevant(node) {
            return node.nodeType === 1 && (node.matches('video,iframe') || node.shadowRoot || node.querySelector('video,iframe') || Array.from(node.querySelectorAll('*')).some(host => host.shadowRoot));
        }
        function observeRoot(root) {
            if (roots.has(root)) return;
            const observer = new MutationObserver(mutations => {
                if (mutations.some(m => Array.from(m.removedNodes).some(relevant) || Array.from(m.addedNodes).some(relevant))) queueScan();
                // 新增组件可能通过 Shadow DOM 挂载媒体，仅检查新子树。
                for (const mutation of mutations) for (const node of mutation.addedNodes) {
                    if (node.nodeType !== 1) continue;
                    if (node.shadowRoot) { observeRoot(node.shadowRoot); queueScan(); }
                    for (const host of node.querySelectorAll('*')) if (host.shadowRoot) { observeRoot(host.shadowRoot); queueScan(); }
                }
            });
            observer.observe(root, { childList: true, subtree: true });
            roots.set(root, observer);
        }
        function scan() {
            if (disposed || !isServiceActive) return;
            stats.scans++;
            for (const [video, cleanup] of videos) if (!attached(video)) { cleanup(); videos.delete(video); }
            for (const [frame, cleanup] of frames) if (!frame.isConnected) { cleanup(); frames.delete(frame); }
            for (const [root, observer] of roots) {
                const connected = root === document || (root.host ? root.host.isConnected && connectedDocument(root.host.ownerDocument) : connectedDocument(root));
                if (!connected) { observer.disconnect(); roots.delete(root); }
            }
            for (const root of Array.from(roots.keys())) {
                root.querySelectorAll('video').forEach(video => { watch(video); apply(video); });
                for (const host of root.querySelectorAll('*')) if (host.shadowRoot) observeRoot(host.shadowRoot);
                for (const frame of root.querySelectorAll('iframe')) {
                    if (!frames.has(frame)) {
                        const load = () => {
                            for (const [oldRoot, observer] of roots) if (oldRoot !== document && !oldRoot.host && oldRoot.defaultView?.frameElement === frame) {
                                observer.disconnect(); roots.delete(oldRoot);
                            }
                            queueScan();
                        };
                        frame.addEventListener('load', load);
                        frames.set(frame, () => frame.removeEventListener('load', load));
                    }
                    try { if (frame.contentDocument) observeRoot(frame.contentDocument); } catch (_) {}
                }
            }
            // 新发现的同源 iframe / shadow root 在下一轮扫描应用，最多同时保留一个扫描任务。
            const pendingMedia = Array.from(roots.keys()).some(root => Array.from(root.querySelectorAll('video')).some(video => !videos.has(video)));
            if (pendingMedia) queueScan();
            updateStats();
        }
        function dispose() {
            disposed = true;
            if (scanTimer !== null) scriptClearTimeout(scanTimer);
            scanTimer = null;
            for (const cleanup of videos.values()) cleanup();
            for (const observer of roots.values()) observer.disconnect();
            for (const cleanup of frames.values()) cleanup();
            videos.clear(); roots.clear(); frames.clear(); updateStats();
            isVideoSpeedEngineInitialized = false;
            refreshVideoSpeedEngine = null;
            disposeVideoSpeedEngine = null;
            window.removeEventListener('pagehide', dispose);
        }
        observeRoot(document);
        refreshVideoSpeedEngine = queueScan;
        disposeVideoSpeedEngine = dispose;
        isVideoSpeedEngineInitialized = true;
        window.addEventListener('pagehide', dispose);
        scan();
    }

    // ===================================================================================
    /** 只识别平台文章的 100ms 阅读计时，复用平台回调和保存完成流程。 */
    function initializeArticleTimingEngine() {
        if (window.__sclpaArticleTimingEngine) return;
        const siteWindow = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
        const nativeSetInterval = siteWindow.setInterval;
        const nativeClearInterval = siteWindow.clearInterval;
        const records = new Map();
        const engine = { records, acceleratedTicks: 0 };
        window.__sclpaArticleTimingEngine = engine;

        siteWindow.setInterval = function(callback, delay, ...args) {
            let articleCallback = false;
            if (typeof callback === 'function' && Number(delay) === 100 &&
                /\/(?:imageandtext|articleplayerpage)(?:[/?]|$)/i.test(location.hash)) {
                const source = Function.prototype.toString.call(callback);
                articleCallback = source.includes('precossTime') && source.includes('ImageAndTextInfo') && source.includes('totalSeconds');
            }
            if (!articleCallback) return nativeSetInterval.call(this, callback, delay, ...args);
            const record = { id: null, carry: 0, lastRate: 1, cancelled: false, lastTick: performance.now(), missingOwnerAt: null };
            record.id = scriptSetInterval(function(...callbackArgs) {
                const now = performance.now();
                const elapsed = now - record.lastTick;
                record.lastTick = now;
                const component = document.querySelector('.image-and-text')?.__vue__;
                const onArticle = /\/(?:imageandtext|articleplayerpage)(?:[/?]|$)/i.test(location.hash);
                if (!component) record.missingOwnerAt ??= now; else record.missingOwnerAt = null;
                if (!onArticle || (component?.countdown != null && component.countdown !== record.id) ||
                    (record.missingOwnerAt !== null && now - record.missingOwnerAt > 5000)) {
                    siteWindow.clearInterval(record.id);
                    return;
                }
                const active = GM_getValue('sclpa_service_active', true) && component?.countdown === record.id &&
                    /\/(?:imageandtext|articleplayerpage)(?:[/?]|$)/i.test(location.hash);
                const requested = Number(GM_getValue('sclpa_playback_rate', 6));
                const rate = active && Number.isFinite(requested) ? Math.min(16, Math.max(1, requested)) : 1;
                if (record.lastRate !== rate) record.carry = 0;
                record.lastRate = rate;
                // 用真实执行间隔维持倍率；长时间冻结不补算为已学习，更不积压完成请求。
                record.carry += rate * (elapsed > 2000 ? 1 : Math.max(0, elapsed / 100));
                const ticks = Math.floor(record.carry);
                record.carry -= ticks;
                for (let index = 0; index < ticks && !record.cancelled; index++) {
                    callback.apply(this, callbackArgs);
                    if (rate > 1) engine.acceleratedTicks++;
                }
            }, delay, ...args);
            records.set(record.id, record);
            return record.id;
        };
        siteWindow.clearInterval = function(id) {
            const record = records.get(id);
            if (record) {
                record.cancelled = true;
                records.delete(id);
                return scriptClearInterval(id);
            }
            return nativeClearInterval.call(this, id);
        };
    }

    /**
     * 后台播放守护。
     * 不重写全局 Object.defineProperty，也不伪造 document.hidden；前者会阻断本脚本
     * 为单个播放器安装的倍速 setter，后者会破坏站点自己的可见性逻辑。
     */
    function initializeVideoPlaybackFixes() {
        debugLog('[Script] 初始化后台播放守护：保留浏览器原生可见性与属性 API。');
    }

    /**
     * 当站点在页面失焦或后台暂停视频时，尝试恢复播放与当前倍速。
     * 浏览器仍可能对后台标签进行原生节流；本函数不会修改浏览器调度策略。
     */
    function installBackgroundPlaybackGuard(video, reapplySpeed) {
        if (!video || backgroundPlaybackGuards.has(video)) return;
        video.dataset.sclpaBackgroundGuardInstalled = 'true';

        let restoreTimer = null;
        const restorePlayback = () => {
            if (!isServiceActive || !video.isConnected || video.ended || restoreTimer) return;
            restoreTimer = scriptSetTimeout(() => {
                restoreTimer = null;
                if (!isServiceActive || !video.isConnected || video.ended) return;
                reapplySpeed();
                if (video.paused) {
                    video.play().catch(error => {
                        console.debug('[Script] 后台恢复播放被浏览器拒绝：', error);
                    });
                }
            }, 150);
        };

        const handleVisibilityChange = () => {
            if (video.ownerDocument.hidden) restorePlayback();
        };
        const handlePause = () => {
            if (video.ownerDocument.hidden && !video.ended) restorePlayback();
        };
        const ownerDocument = video.ownerDocument;
        const ownerWindow = ownerDocument.defaultView;
        const docListen = ownerDocument === document ? nativeDocAddEventListener : ownerDocument.addEventListener.bind(ownerDocument);
        docListen('visibilitychange', handleVisibilityChange, true);
        nativeWinAddEventListener('blur', restorePlayback, true);
        if (ownerWindow && ownerWindow !== window) ownerWindow.addEventListener('blur', restorePlayback, true);
        video.addEventListener('pause', handlePause);
        backgroundPlaybackGuards.set(video, () => {
            scriptClearTimeout(restoreTimer);
            ownerDocument.removeEventListener('visibilitychange', handleVisibilityChange, true);
            window.removeEventListener('blur', restorePlayback, true);
            if (ownerWindow && ownerWindow !== window) ownerWindow.removeEventListener('blur', restorePlayback, true);
            video.removeEventListener('pause', handlePause);
            delete video.dataset.sclpaBackgroundGuardInstalled;
        });
    }

    function cleanupDetachedVideoGuards() {
        for (const [video, cleanup] of backgroundPlaybackGuards) {
            if (!video.isConnected) {
                cleanup();
                backgroundPlaybackGuards.delete(video);
            }
        }
    }


    /**
     * Safely navigate back to the corresponding course list
     * This function is now mostly a fallback, as direct button clicks are preferred.
     */
    function safeNavigateBackToList() {
        const hash = window.location.hash.toLowerCase();
        const returnUrl = hash.includes('public') || hash.includes('openplayer') || hash.includes('imageandtext') || hash.includes('openonlineexam')
            ? 'https://zyys.ihehang.com/#/publicDemand'
            : 'https://zyys.ihehang.com/#/specialized';
        debugLog(`[Script] Fallback: Navigating back to list: ${returnUrl}`);
        window.location.href = returnUrl;
    }

    /**
     * Decide next action after a course (including all its chapters) is completed.
     * This function is crucial for determining whether to proceed to exam or continue course swiping.
     */
    function safeNavigateAfterCourseCompletion() {
        const hash = window.location.hash.toLowerCase();
        currentNavContext = GM_getValue('sclpa_nav_context', ''); // Ensure context is fresh
        debugLog('[Script] safeNavigateAfterCourseCompletion called. Current hash:', hash, 'Context:', currentNavContext);

        // Check if the current page is a player page (video or article player)
        if (hash.includes('/majorplayerpage') || hash.includes('/articleplayerpage') || hash.includes('/openplayer') || hash.includes('/imageandtext')) {
            // If the navigation context is explicitly set to 'exam' (e.g., user clicked '专业课-考试' from panel)
            if (currentNavContext === 'exam') {
                const goToExamButton = findElementByText('button span', '前往考试');
                if (goToExamButton) {
                    debugLog('[Script] Course completed. Context is "exam". Found "前往考试" button, clicking it.');
                    currentExamListRoute = hash.includes('openplayer') || hash.includes('imageandtext')
                        ? 'https://zyys.ihehang.com/#/openOnlineExam'
                        : 'https://zyys.ihehang.com/#/onlineExam';
                    clickElement(goToExamButton.closest('button'));
                    return; // Exit after clicking exam button
                } else {
                    debugLog('[Script] Course completed. Context is "exam" but "前往考试" button not found, navigating back to exam list.');
                    // Navigate to appropriate exam list if '前往考试' isn't found
                    const examReturnUrl = hash.includes('openplayer') || hash.includes('imageandtext') ? 'https://zyys.ihehang.com/#/openOnlineExam' : 'https://zyys.ihehang.com/#/onlineExam';
                    currentExamListRoute = examReturnUrl;
                    window.location.href = examReturnUrl;
                    return;
                }
            } else {
                // For majorPlayerPage, navigation is now handled by the dedicated handler.
                if (hash.includes('/majorplayerpage')) {
                    debugLog('[Script] Professional Course completed. Awaiting main loop handler for navigation.');
                } else {
                    // For public courses (or other non-majorPlayerPage players), use general navigation
                    debugLog('[Script] Public Course completed. Navigating back to general course list.');
                    safeNavigateBackToList();
                }
                return; // Exit after attempting navigation
            }
        }

        // Fallback for other cases (e.g., if this function is called from a non-player page unexpectedly)
        debugLog('[Script] safeNavigateAfterCourseCompletion called from non-player page or unhandled scenario. Navigating back to general course list.');
        safeNavigateBackToList();
    }


    // ===================================================================================
    // --- 主循环与启动器 (Main Loop & Initiator) ---
    // ===================================================================================

    /**
     * [FIXED] Dedicated handler for the professional course player page (/majorPlayerPage).
     * This function's only job is to detect the final completion popup and navigate.
     * @returns {boolean} - Returns true if navigation was initiated, otherwise false.
     */
    function handleMajorPlayerPage() {
        // Priority 1: Check for the "Congratulations" popup. Its presence means the course is finished.
        const completionPopup = Array.from(document.querySelectorAll('.el-message-box'))
            .find(popup => isElementVisible(popup) && popup.innerText.includes('恭喜您已经完成所有课程学习'));
        if (completionPopup && completionPopup.innerText.includes('恭喜您已经完成所有课程学习')) {
            debugLog('[Script] Completion popup detected. This signifies the course is finished. Navigating to professional courses list.');
            const navButton = document.getElementById('nav-specialized-btn');
            if (navButton) {
                clickElement(navButton);
            } else {
                console.warn('[Script] Could not find "专业课程" button (nav-specialized-btn) for navigation. Falling back to URL change.');
                window.location.href = 'https://zyys.ihehang.com/#/specialized';
            }
            // Return true as we've initiated the final navigation action.
            return true;
        }

        // If no popup is found, it means the course is still in progress. Return false.
        return false;
    }


    /**
     * Page router, determines which handler function to execute based on URL hash
     */
    function router() {
        const hash = window.location.hash.toLowerCase();
        debugLog('[Script] Router: Current hash is', hash);
        if (hash.includes('/specialized')) {
            handleCourseListPage('专业课');
        } else if (hash.includes('/publicdemand')) {
            handleCourseListPage('公需课');
        } else if (hash.includes('/examination')) {
            handleExamPage();
        } else if (hash.includes('/majorplayerpage') || hash.includes('/articleplayerpage') || hash.includes('/openplayer') || hash.includes('/imageandtext')) {
             handleLearningPage();
        } else if (hash.includes('/onlineexam') || hash.includes('/openonlineexam')) {
            handleExamListPage();
        } else {
            debugLog('[Script] Router: No specific handler for current hash, idling.');
        }
    }

    /**
     * Main script loop, executed every 2 seconds
     */
    function mainLoop() {
        runtimeKeepAwake.sync();
        renderPanelStatus();
        debugLog('[Script] Main loop running...');
        const currentHash = window.location.hash; // Get current hash at the start of the loop

        // Detect hash change to reset states
        if (currentHash !== currentPageHash) {
            const oldHash = currentPageHash;
            currentPageHash = currentHash; // Update currentPageHash
            debugLog(`[Script] Hash changed from ${oldHash} to ${currentHash}.`);
            // SPA 路由通常不会重载脚本；确认路由变化后允许下一阶段继续前进。
            allInOneTransitionPending = false;

            // If exiting an examination page, clean up AI panel and related flags
            if (oldHash.includes('/examination') && !currentHash.includes('/examination')) {
                const aiPanel = document.getElementById('ai-helper-panel');
                if (aiPanel) aiPanel.remove();
                currentQuestionBatchText = ''; // Reset batch text on exam page exit
                isAiAnswerPending = false;
                aiBatchGeneration++;
                isSubmittingExam = false;
                debugLog('[Script] Exited examination page, reset AI related flags.');
            }
        }

        // Always reset unfinishedTabClicked if we are on a course list page or exam list page.
        // This ensures that even if the hash doesn't change (e.g., page reload to same hash),
        // the "未完成" tab logic is re-evaluated.
        if (currentHash.includes('/specialized') || currentHash.includes('/publicdemand') ||
            currentHash.includes('/onlineexam') || currentHash.includes('/openonlineexam')) {
            if (unfinishedTabClicked) { // Only log if it's actually being reset
                debugLog('[Script] Resetting unfinishedTabClicked flag for current list page.');
            }
            unfinishedTabClicked = false;
        }

        if (isServiceActive) {
            // High-priority handler for the professional course player page.
            if (currentHash.toLowerCase().includes('/majorplayerpage')) {
                // If the handler initiates navigation, it returns true.
                // We should then skip the rest of the main loop for this cycle.
                if (handleMajorPlayerPage()) {
                    return;
                }
            }
            // Handle other generic popups
            handleGenericPopups();
        }

        // Route to the appropriate page handler
        router();
    }

    /**
     * Start the script
     */
    function startScript() {
        debugLog(`[Script] Sichuan Licensed Pharmacist Continuing Education (v1.4.1) started.`);
        debugLog(`[Script] Service status: ${isServiceActive ? 'Running' : 'Paused'} | Current speed: ${currentPlaybackRate}x`);
        currentPageHash = window.location.hash;
        currentNavContext = GM_getValue('sclpa_nav_context', ''); // Load initial navigation context

        try {
            initializeVideoPlaybackFixes();
        } catch (e) {
            console.error('[Script Error] Failed to initialize video playback fixes during load:', e);
        }

        try {
            createModeSwitcherPanel(); // This creates the UI panel
        } catch (e) {
            console.error('[Script Error] Failed to create Mode Switcher Panel during load:', e);
        }

        runtimeKeepAwake.sync();

        // Start the main loop
        scriptSetInterval(mainLoop, 2000);
        debugLog('[Script] Main loop initiated.');
    }

    // 在站点创建文章计时器前安装；不启用旧的全局 Date/计时器加速。
    initializeArticleTimingEngine();

    // 脚本管理器可能在 load 已触发后注入；两种时机均走同一个启动入口。
    if (document.readyState === 'complete') {
        startScript();
    } else {
        window.addEventListener('load', startScript, { once: true });
    }

})();
