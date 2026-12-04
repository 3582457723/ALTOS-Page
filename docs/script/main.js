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

    // 表示する文章セット
    const phrases = [
        "これぞ、次世代のOS",
        "型落ちさえも現役へ",
        "あなたの個性をUIから",
        "1文字さえも盗ませない",
        "いつでも、どこでも、インターネット",
        "タッチするだけを、もう一度",
        "さぁ、行きましょう",
        "あなただけの次世代へ",
        "ALTOS"
    ];

    let textIndex = 0;
    let charIndex = 0;
    let isDeleting = false;

    // 速度の設定（ミリ秒）
    const typingSpeed = 100;   // 文字を打つ速さ
    const deletingSpeed = 50;  // 文字を消す速さ
    const pauseTime = 1500;    // 打ち終わった後の待機時間（1.5秒）

    function typeEffect() {
        const currentText = phrases[textIndex];

        if (isDeleting) {
            // 1文字ずつ消す
            charIndex--;
        } else {
            // 1文字ずつ打つ
            charIndex++;
        }

        textElement.textContent = currentText.substring(0, charIndex);

        let nextDelay = isDeleting ? deletingSpeed : typingSpeed;

        // すべて打ち終わった場合
        if (!isDeleting && charIndex === currentText.length) {
            // ★最後の文章（ALTOS）に到達したら、ここでアニメーションを完全に停止する
            if (textIndex === phrases.length - 1) {
                return; 
            }
            isDeleting = true;
            nextDelay = pauseTime;
        } 
        // すべて消し終わった場合
        else if (isDeleting && charIndex === 0) {
            isDeleting = false;
            textIndex++; // 次の文章へ
            nextDelay = 400; // 次の文字を打ち始める前のわずかな間
        }

        setTimeout(typeEffect, nextDelay);
    }

    // アニメーション開始
    typeEffect();
});