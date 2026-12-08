document.addEventListener("DOMContentLoaded", () => {
    const container = document.getElementById("welcome-box");
    if (!container) return;

    // 表示する多言語リスト
    const originalGreetings = [
        "Welcome to ALTOS",                  // 英語
        "ようこそ、ALTOSへ",                  // 日本語
        "Добро пожаловать в ALTOS",          // ロシア語
        "歡迎嚟到 ALTOS",                     // 広東語（公東語）
        "歡迎來到 ALTOS",                     // 台湾中国語（繁体字）
        "Willkommen bei ALTOS",              // ドイツ語
        "Bienvenue chez ALTOS",              // フランス語
        "Witamy w ALTOS",                    // ポーランド語
        "Sveiki atvykę į ALTOS",             // リトアニア語
        "مرحباً بكم في ALTOS",               // アラビア語（標準）
        "ALTOS में आपका स्वागत है",            // ヒンディー語
        "أهلاً بيكم في ALTOS",               // エジプト・アラビア語
        "Καλώς ήρθατε στο ALTOS",            // ギリシャ語
        "Bem-vindo à ALTOS",                 // ポルトガル語
        "Bem-vindo ao ALTOS",                // ブラジル・ポルトガル語
        "Ungil besul a ALTOS",               // パラオ語
        "Bienvenido a ALTOS",                // スペイン語
        "ALTOS에 오신 것을 환영합니다",        // 韓国語
        "欢迎来到 ALTOS"                      // 中国語（簡体字）
    ];

    // Keep all legacy greetings, and add the full locale dictionary.
    const locales=window.ALTOS_LOCALES||{};
    const selected=window.ALTOS_ACTIVE_LOCALE||"ja";
    const legacyCodes=["en","ja","ru","yue","zh-Hant","de","fr","pl","lt","ar","hi","ar-EG","el","pt","pt-BR","pau","es","ko","zh-Hans"];
    const greetings=Object.entries(locales).map(([code,value])=>({code,text:value.welcome}));
    const seen=new Set(greetings.map(g=>g.text));
    originalGreetings.forEach((text,i)=>{if(!seen.has(text)){greetings.push({code:legacyCodes[i]||"und",text});seen.add(text);}});
    const initialIndex=Math.max(0,greetings.findIndex(g=>g.code===selected));
    let currentIndex=initialIndex;
    const elements=greetings.map(g=>{
        const div=document.createElement("div");
        div.className="lang-item";
        div.textContent=g.text;
        div.lang=g.code;div.dir="auto";
        return div;
    });

    // それぞれの要素に適切な位置クラスを割り当てる関数
    function updatePositions() {
        const total = elements.length;
        // 1つ前と1つ後のインデックスを計算（ループするように剰余演算を使用）
        const prevIndex = (currentIndex - 1 + total) % total;
        const nextIndex = (currentIndex + 1) % total;
        const exitIndex = (currentIndex - 2 + total) % total;

        elements.forEach((el, index) => {
            // クラスをリセット
            el.className = "lang-item";

            if (index === currentIndex) {
                el.classList.add("active");   // 中央（ズームイン）
            } else if (index === prevIndex) {
                el.classList.add("prev");     // 上（スライドアウト＆ズームアウト）
            } else if (index === nextIndex) {
                el.classList.add("next");     // 下（待機位置へスライドイン）
            } else if (index === exitIndex) {
                el.classList.add("exit-top"); // さらに上へ消えるアニメーション用
            }
        });
    }

    container.replaceChildren(...elements);
    updatePositions();

    // Multilingual carousel: automatic time-based animation, independent of scrolling.
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer = null;
    let visible = true;
    function syncGreetings() {
        if (timer !== null) { clearInterval(timer); timer = null; }
        if (motion.matches) {
            currentIndex = initialIndex;
            updatePositions();
        } else if (visible && !document.hidden) {
            timer = setInterval(() => {
                currentIndex = (currentIndex + 1) % elements.length;
                updatePositions();
            }, 2500);
        }
    }
    if ("IntersectionObserver" in window) {
        const observer = new IntersectionObserver(entries => {
            visible = entries[0].isIntersecting;
            syncGreetings();
        });
        observer.observe(container);
    }
    document.addEventListener("visibilitychange", syncGreetings);
    if (motion.addEventListener) motion.addEventListener("change", syncGreetings);
    else if (motion.addListener) motion.addListener(syncGreetings);
    syncGreetings();
});

// Only the product introduction is driven by scroll. Greetings and typewriter remain independent.
document.addEventListener("DOMContentLoaded", () => {
    const intro = document.getElementById("scroll-intro");
    const stage = intro?.querySelector(".intro-stage");
    const points = intro ? Array.from(intro.querySelectorAll(".intro-product-point")) : [];
    if (!intro || !stage || !points.length) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const clamp = n => Math.max(0, Math.min(1, n));
    const ease = n => { n = clamp(n); return n * n * (3 - 2 * n); };
    let frame = 0;
    function render() {
        frame = 0;
        if (motion.matches) return;
        const rect = intro.getBoundingClientRect();
        const sticky = getComputedStyle(stage).position === "sticky";
        const vh = window.innerHeight;
        let progress;
        if (sticky) {
            const stickyTop = parseFloat(getComputedStyle(stage).top) || 0;
            progress = clamp((stickyTop - rect.top) / Math.max(1, rect.height - stage.offsetHeight));
        } else {
            // Short or mobile viewports use normal scrolling and viewport-linked reveals.
            progress = clamp((vh - rect.top) / Math.max(1, rect.height));
        }
        intro.style.setProperty("--intro-progress", progress);
        points.forEach((point, index) => {
            const reveal = sticky
                ? ease((progress - index * .20) / .50)
                : ease((vh * .92 - (point.getBoundingClientRect().top - (parseFloat(point.style.getPropertyValue("--point-y")) || 0))) / Math.max(1, vh * .20));
            // Keep text readable even before its reveal.
            point.style.setProperty("--point-opacity", .78 + .22 * reveal);
            point.style.setProperty("--point-y", (14 * (1 - reveal)) + "px");
        });
    }
    function requestRender() {
        if (!frame && !motion.matches) frame = requestAnimationFrame(render);
    }
    function syncMotion() {
        intro.classList.toggle("is-scroll-enhanced", !motion.matches);
        if (motion.matches) {
            if (frame) cancelAnimationFrame(frame);
            frame = 0;
            intro.style.removeProperty("--intro-progress");
            points.forEach(point => {point.style.removeProperty("--point-opacity");point.style.removeProperty("--point-y");});
        } else requestRender();
    }
    window.addEventListener("scroll", requestRender, { passive: true });
    window.addEventListener("resize", requestRender, { passive: true });
    window.addEventListener("pageshow", requestRender);
    if (motion.addEventListener) motion.addEventListener("change", syncMotion);
    else if (motion.addListener) motion.addListener(syncMotion);
    syncMotion();
});

(async function () {
    const hero = document.getElementById("altos-hero");
    const text = document.getElementById("altos-text");
    const status = document.getElementById("altos-status");

    if (!hero || !text || !status) return;

    /* アニメーション設定 */
    const config = {
        keySpeed: 55,
        kanaDelay: 1,
        conversionDelay: 5,
        beforeConversion: 5,
        displayTime: 1800,
        eraseSpeed: 35,
        nextDelay: 250,
        startDelay: 500
    };

    /*
     * 文章データ
     * ["変換後の文字", "変換前の読み"]
     */
    const sentences = [
        [
            ["これぞ、", "これぞ、"],
            ["次世代", "じせだい"],
            ["の", "の"],
            ["OS", "OS"]
        ],
        [
            ["型落ち", "かたおち"],
            ["さえも", "さえも"],
            ["現役", "げんえき"],
            ["へ", "へ"]
        ],
        [
            ["あなたの", "あなたの"],
            ["個性", "こせい"],
            ["を", "を"],
            ["UI", "UI"],
            ["から", "から"]
        ],
        [
            ["1文字", "いちもじ"],
            ["さえも", "さえも"],
            ["盗ませない", "ぬすませない"]
        ],
        [
            ["いつでも、", "いつでも、"],
            ["どこでも、", "どこでも、"],
            ["インターネット", "いんたーねっと"]
        ],
        [
            ["タッチ", "たっち"],
            ["するだけを、", "するだけを、"],
            ["もう", "もう"],
            ["一度", "いちど"]
        ],
        [
            ["さぁ、", "さぁ、"],
            ["行きましょう", "いきましょう"]
        ],
        [
            ["あなただけの", "あなただけの"],
            ["次世代", "じせだい"],
            ["へ", "へ"]
        ],
        [
            ["ALTOS", "ALTOS"]
        ]
    ];

    /* ローマ字変換テーブル */
    const romaji = {
        "あ":"a",  "い":"i",  "う":"u",  "え":"e",  "お":"o",
        "か":"ka", "き":"ki", "く":"ku", "け":"ke", "こ":"ko",
        "さ":"sa", "し":"shi","す":"su", "せ":"se", "そ":"so",
        "た":"ta", "ち":"chi","つ":"tsu","て":"te", "と":"to",
        "な":"na", "に":"ni", "ぬ":"nu", "ね":"ne", "の":"no",
        "は":"ha", "ひ":"hi", "ふ":"fu", "へ":"he", "ほ":"ho",
        "ま":"ma", "み":"mi", "む":"mu", "め":"me", "も":"mo",
        "や":"ya", "ゆ":"yu", "よ":"yo",
        "ら":"ra", "り":"ri", "る":"ru", "れ":"re", "ろ":"ro",
        "わ":"wa", "を":"wo", "ん":"nn",

        "が":"ga", "ぎ":"gi", "ぐ":"gu", "げ":"ge", "ご":"go",
        "ざ":"za", "じ":"ji", "ず":"zu", "ぜ":"ze", "ぞ":"zo",
        "だ":"da", "ぢ":"di", "づ":"du", "で":"de", "ど":"do",
        "ば":"ba", "び":"bi", "ぶ":"bu", "べ":"be", "ぼ":"bo",
        "ぱ":"pa", "ぴ":"pi", "ぷ":"pu", "ぺ":"pe", "ぽ":"po",

        "きゃ":"kya", "きゅ":"kyu", "きょ":"kyo",
        "しゃ":"sha", "しゅ":"shu", "しょ":"sho",
        "ちゃ":"cha", "ちゅ":"chu", "ちょ":"cho",
        "にゃ":"nya", "にゅ":"nyu", "にょ":"nyo",
        "ひゃ":"hya", "ひゅ":"hyu", "ひょ":"hyo",
        "みゃ":"mya", "みゅ":"myu", "みょ":"myo",
        "りゃ":"rya", "りゅ":"ryu", "りょ":"ryo",
        "ぎゃ":"gya", "ぎゅ":"gyu", "ぎょ":"gyo",
        "じゃ":"ja",  "じゅ":"ju",  "じょ":"jo",
        "びゃ":"bya", "びゅ":"byu", "びょ":"byo",
        "ぴゃ":"pya", "ぴゅ":"pyu", "ぴょ":"pyo",

        "ぁ":"xa", "ぃ":"xi", "ぅ":"xu",
        "ぇ":"xe", "ぉ":"xo",
        "ゃ":"xya", "ゅ":"xyu", "ょ":"xyo",
        "っ":"xtu",
        "ー":"-",
        "、":",",
        "。":"."
    };

    const sleep = ms => new Promise(resolve =>
        setTimeout(resolve, ms)
    );

    /* 入力速度にわずかな揺らぎを持たせる */
    function keyDelay() {
        return config.keySpeed * (0.7 + Math.random() * 0.6);
    }

    /* ひらがなを入力単位に分割 */
    function tokenize(reading) {
        const tokens = [];

        for (let i = 0; i < reading.length; i++) {
            const pair = reading.slice(i, i + 2);

            if (pair.length === 2 && romaji[pair]) {
                tokens.push(pair);
                i++;
            } else {
                tokens.push(reading[i]);
            }
        }

        return tokens;
    }

    /* ローマ字からひらがなへの入力演出 */
    async function typeReading(reading, element) {
        const tokens = tokenize(reading);
        let confirmed = "";
        let pending = "";

        for (let i = 0; i < tokens.length; i++) {
            const kana = tokens[i];

            /* 小さい「っ」の入力 */
            if (kana === "っ" && tokens[i + 1]) {
                const next = romaji[tokens[i + 1]] || "";

                if (/^[bcdfghjklmpqrstvwxyz]/.test(next)) {
                    pending = next[0];
                    element.textContent = confirmed + pending;
                    await sleep(keyDelay());
                    continue;
                }
            }

            const keys = romaji[kana] || kana;
            let raw = pending;

            for (const key of keys) {
                raw += key;
                element.textContent = confirmed + raw;
                await sleep(keyDelay());
            }

            if (pending) {
                confirmed += "っ";
                pending = "";
            }

            await sleep(config.kanaDelay);

            confirmed += kana;
            element.textContent = confirmed;
        }
    }

    /* 文章全体を入力する */
    async function typeSentence(sentence) {
        const elements = [];

        for (const [finalText, reading] of sentence) {
            const element = document.createElement("span");

            element.className = "composing";
            text.appendChild(element);

            await typeReading(reading, element);

            elements.push({
                element,
                finalText,
                reading
            });
        }

        await sleep(config.beforeConversion);

        /* 単語・文節ごとに変換 */
        for (const item of elements) {
            const {
                element,
                finalText,
                reading
            } = item;

            element.className = "converting";

            await sleep(config.conversionDelay);

            if (finalText !== reading) {
                element.textContent = finalText;
                await sleep(config.conversionDelay);
            }

            element.className = "";
        }

        /* 完全確定 */
        text.textContent = sentence
            .map(item => item[0])
            .join("");

        status.textContent = text.textContent;
    }

    /* バックスペース風の削除 */
    async function eraseSentence() {
        const characters = Array.from(text.textContent);

        while (characters.length > 0) {
            characters.pop();
            text.textContent = characters.join("");
            await sleep(config.eraseSpeed);
        }
    }

    /* 動きを減らす設定への対応 */
    if (window.matchMedia(
        "(prefers-reduced-motion: reduce)"
    ).matches) {
        text.textContent = "ALTOS";
        status.textContent = "ALTOS";
        hero.classList.add("finished");
        return;
    }

    /* Start the original typewriter only when its hero enters the viewport. */
    if ("IntersectionObserver" in window) {
        await new Promise(resolve => {
            const observer = new IntersectionObserver(entries => {
                if (entries.some(entry => entry.isIntersecting)) {
                    observer.disconnect();
                    resolve();
                }
            }, { threshold: .15 });
            observer.observe(hero);
        });
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        text.textContent = "ALTOS";
        status.textContent = "ALTOS";
        hero.classList.add("finished");
        return;
    }
    /* メインアニメーション */
    if(document.readyState==="loading")await new Promise(resolve=>document.addEventListener("DOMContentLoaded",resolve,{once:true}));
    await window.ALTOS_TRANSLATIONS_READY;
    const locale=window.ALTOS_ACTIVE_LOCALE||"ja";
    async function typeLocalized(sentence){
        const original=sentence.map(item=>item[0]).join("");
        const translated=window.ALTOS_TRANSLATE?.(original)||original;
        text.lang=translated===original?"ja":locale;text.dir="auto";
        for(const char of Array.from(translated)){text.textContent+=char;await sleep(keyDelay());}
        status.textContent=translated;status.lang=text.lang;
    }
    await sleep(config.startDelay);
    text.textContent = "";

    for (let i = 0; i < sentences.length; i++) {
        if(locale==="ja")await typeSentence(sentences[i]);else await typeLocalized(sentences[i]);

        /* 最後の文章で完全停止 */
        if (i === sentences.length - 1) {
            hero.classList.add("finished");
            break;
        }

        await sleep(config.displayTime);
        await eraseSentence();
        await sleep(config.nextDelay);
    }
})();