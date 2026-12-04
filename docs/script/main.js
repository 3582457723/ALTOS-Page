document.addEventListener("DOMContentLoaded", () => {
    const container = document.getElementById("welcome-box");

    // 表示する多言語リスト
    const greetings = [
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

    // 最初は画像と同じ「ようこそ、ALTOSへ（インデックス1）」を中央にする
    let currentIndex = 1;

    // 配列から要素を生成してHTMLに追加
    const elements = greetings.map((text) => {
        const div = document.createElement("div");
        div.className = "lang-item";
        div.textContent = text;
        container.appendChild(div);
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

    // 初回表示を実行
    updatePositions();

    // 2.5秒（2500ミリ秒）ごとに次の言語へ切り替え
    setInterval(() => {
        currentIndex = (currentIndex + 1) % elements.length;
        updatePositions();
    }, 2500);
});

document.addEventListener("DOMContentLoaded", () => {
    const textElement = document.getElementById("typewriter-text");

    // 各フレーズを「文節（単語）ごとのローマ字ステップと変換結果」で定義
    const phrases = [
        [
            { steps: ["k", "こ", "こr", "これ", "これz", "これぞ", "これぞ、"], converted: "これぞ、" },
            { steps: ["j", "じ", "じs", "じせ", "じせd", "じせだ", "じせだい"], converted: "次世代" },
            { steps: ["n", "の"], converted: "の" },
            { steps: ["O", "OS"], converted: "OS" }
        ],
        [
            { steps: ["k", "か", "かt", "かた", "かたお", "かたおt", "かたおち"], converted: "型落ち" },
            { steps: ["s", "さ", "さえ", "さえm", "さえも"], converted: "さえも" },
            { steps: ["g", "げ", "げn", "げん", "げんえ", "げんえk", "げんえき"], converted: "現役" },
            { steps: ["h", "へ"], converted: "へ" }
        ],
        [
            { steps: ["a", "あn", "あな", "あなt", "あなた", "あなたn", "あなたの"], converted: "あなたの" },
            { steps: ["k", "こ", "こs", "こせ", "こせい"], converted: "個性" },
            { steps: ["w", "を"], converted: "を" },
            { steps: ["U", "UI"], converted: "UI" },
            { steps: ["k", "か", "かr", "から"], converted: "から" }
        ],
        [
            { steps: ["1"], converted: "1" },
            { steps: ["m", "も", "もj", "もじ"], converted: "文字" },
            { steps: ["s", "さ", "さえ", "さえm", "さえも"], converted: "さえも" },
            { steps: ["n", "ぬ", "ぬs", "ぬす", "ぬすm", "ぬすま", "ぬすまs", "ぬすませ", "ぬすませn", "ぬすませな", "ぬすませない"], converted: "盗ませない" }
        ],
        [
            { steps: ["i", "いt", "いつ", "いつd", "いつでも", "いつでも、"], converted: "いつでも、" },
            { steps: ["d", "ど", "どk", "どこ", "どこd", "どこで", "どこでも", "どこでも、"], converted: "どこでも、" },
            { steps: ["i", "いn", "いん", "いんt", "いんた", "いんたー", "いんたーn", "いんたーね", "いんたーねt", "いんたーねっ", "いんたーねっと"], converted: "インターネット" }
        ],
        [
            { steps: ["t", "た", "たt", "たっ", "たっt", "たっち"], converted: "タッチ" },
            { steps: ["s", "す", "すr", "する", "するd", "するだ", "するだけ", "するだけw", "するだけを", "するだけを、"], converted: "するだけを、" },
            { steps: ["m", "も", "もう", "もうi", "もうい", "もういt", "もういっ", "もういっt", "もういっち", "もういっちょ", "もういっちど"], converted: "もう一度" }
        ],
        [
            { steps: ["s", "さ", "さぁ", "さぁ、"], converted: "さぁ、" },
            { steps: ["i", "い", "いk", "いき", "いきm", "いきま", "いきまs", "いきまし", "いきましょ", "いきましょう"], converted: "行きましょう" }
        ],
        [
            { steps: ["a", "あn", "あな", "あなt", "あなた", "あなたd", "あなただけ", "あなただけn", "あなただけの"], converted: "あなただけの" },
            { steps: ["j", "じ", "じs", "じせ", "じせd", "じせだ", "じせだい"], converted: "次世代" },
            { steps: ["h", "へ"], converted: "へ" }
        ],
        [
            { steps: ["A", "AL", "ALT", "ALTO", "ALTOS"], converted: "ALTOS" }
        ]
    ];

    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    async function runSequence() {
        for (let pIdx = 0; pIdx < phrases.length; pIdx++) {
            const segments = phrases[pIdx];
            const isLastPhrase = (pIdx === phrases.length - 1);

            // 1. ローマ字入力 → ひらがな化フェーズ
            let typedHiragana = "";
            for (let sIdx = 0; sIdx < segments.length; sIdx++) {
                const seg = segments[sIdx];
                for (let stepIdx = 0; stepIdx < seg.steps.length; stepIdx++) {
                    const currentInput = typedHiragana + seg.steps[stepIdx];
                    if (isLastPhrase) {
                        textElement.textContent = currentInput;
                    } else {
                        textElement.innerHTML = `<span class="ime-unconverted">${currentInput}</span>`;
                    }
                    await sleep(65); // キータイピングの間隔
                }
                typedHiragana += seg.steps[seg.steps.length - 1];
            }

            // 最後の「ALTOS」は変換不要なのでここで確定して終了
            if (isLastPhrase) {
                textElement.textContent = "ALTOS";
                break;
            }

            await sleep(250); // 打ち終わってスペースキーを押すまでのわずかな間

            // 2. 単語（文節）ごとに漢字・カタカナへ変換フェーズ
            for (let sIdx = 0; sIdx < segments.length; sIdx++) {
                // 変換済みの前半部分
                const convertedPart = segments
                    .slice(0, sIdx + 1)
                    .map(s => s.converted)
                    .join("");
                // まだひらがなの後半部分
                const remainingPart = segments
                    .slice(sIdx + 1)
                    .map(s => s.steps[s.steps.length - 1])
                    .join("");

                // 変換中の文節をハイライト表示
                const highlightedCurrent = segments
                    .slice(0, sIdx)
                    .map(s => s.converted)
                    .join("") + `<span class="ime-converting">${segments[sIdx].converted}</span>`;

                textElement.innerHTML = remainingPart
                    ? `${highlightedCurrent}<span class="ime-unconverted">${remainingPart}</span>`
                    : highlightedCurrent;

                // 変換が必要ない文節（「の」「を」「へ」など）はテンポよく通過
                const rawHira = segments[sIdx].steps[segments[sIdx].steps.length - 1];
                const needsConversion = (rawHira !== segments[sIdx].converted);
                await sleep(needsConversion ? 240 : 70);
            }

            // 3. Enterキーで全確定（下線を消す）
            const finalSentence = segments.map(s => s.converted).join("");
            textElement.textContent = finalSentence;

            await sleep(1300); // 確定した文章を読ませる待機時間

            // 4. バックスペースで消去フェーズ
            for (let len = finalSentence.length; len >= 0; len--) {
                textElement.textContent = finalSentence.substring(0, len);
                await sleep(35);
            }

            await sleep(300); // 次の文章を打ち始める前の間
        }
    }

    runSequence();
});