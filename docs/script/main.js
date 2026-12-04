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