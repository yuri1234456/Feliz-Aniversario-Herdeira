
const token = location.pathname.split("/").filter(Boolean).pop();

const loading = document.querySelector("#loading");
const ready = document.querySelector("#ready");
const message = document.querySelector("#message");
const player = document.querySelector("#player");
const playBtn = document.querySelector("#playBtn");

const sessionKey = `oneview-session-${token}`;
let session = sessionStorage.getItem(sessionKey);
let finishing = false;

function showMessage(title, detail) {
  loading.classList.add("hidden");
  ready.classList.add("hidden");

  message.replaceChildren();

  const heading = document.createElement("h2");
  heading.textContent = title;

  const paragraph = document.createElement("p");
  paragraph.textContent = detail;

  message.appendChild(heading);
  message.appendChild(paragraph);
  message.classList.remove("hidden");
}

async function request(url, options = {}) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      data.error || data.status || "Não foi possível acessar este vídeo."
    );
  }

  return data;
}

function randomSession() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);

  return Array.from(
    bytes,
    b => b.toString(16).padStart(2, "0")
  ).join("");
}

// Verifica disponibilidade do vídeo
(async function init() {
  try {
    const data = await request(
      `/api/video/${encodeURIComponent(token)}/status`
    );

    if (data.status === "consumed") {
      return showMessage(
        "Surpresa já visualizada ❤️",
        "Este vídeo já foi assistido e o link não permite uma nova reprodução."
      );
    }

    if (data.status === "expired") {
      return showMessage(
        "Link expirado",
        "O prazo de 24 horas terminou. Peça um novo link ao remetente."
      );
    }

    if (data.status === "watching" && !session) {
      return showMessage(
        "Vídeo indisponível",
        "Esta surpresa já foi iniciada em outro navegador."
      );
    }

    if (!session) {
      session = randomSession();
      sessionStorage.setItem(sessionKey, session);
    }

    loading.classList.add("hidden");
    ready.classList.remove("hidden");

  } catch (error) {
    showMessage(
      "Não foi possível abrir",
      error.message
    );
  }
})();

// Iniciar reprodução
playBtn.addEventListener("click", async () => {
  if (playBtn.disabled) return;

  playBtn.disabled = true;
  playBtn.textContent = "Preparando sua surpresa...";

  try {
    await request(
      `/api/video/${encodeURIComponent(token)}/start`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ session })
      }
    );

    player.src =
      `/api/video/${encodeURIComponent(token)}/stream?session=${encodeURIComponent(session)}`;

    await player.play();

    playBtn.classList.add("hidden");

  } catch (error) {
    player.pause();
    player.removeAttribute("src");
    player.load();

    playBtn.textContent = "Tentar novamente ❤️";
    playBtn.disabled = false;

    if (error.message.includes("outro dispositivo")) {
      showMessage(
        "Vídeo indisponível",
        error.message
      );
    }
  }
});

// Finalizar e consumir o vídeo
player.addEventListener("ended", async () => {
  if (finishing) return;

  finishing = true;

  try {
    await request(
      `/api/video/${encodeURIComponent(token)}/finish`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ session })
      }
    );

    player.pause();
    player.removeAttribute("src");
    player.load();

    sessionStorage.removeItem(sessionKey);

    showMessage(
      "Surpresa concluída! ❤️",
      "Espero que tenha gostado! Esta mensagem foi preparada com carinho pelo seu amigo Flocos. Feliz aniversário! 🎂🎉"
    );

  } catch (error) {
    finishing = false;

    showMessage(
      "Não foi possível confirmar",
      "A conexão falhou ao finalizar o vídeo. Mantenha esta página aberta e entre em contato com quem enviou o link."
    );

    console.error("Erro ao finalizar vídeo:", error);
  }
});

// Erro durante carregamento ou reprodução
player.addEventListener("error", () => {
  console.error("Erro ao carregar o vídeo:", player.error);

  if (!finishing) {
    playBtn.classList.remove("hidden");
    playBtn.disabled = false;
    playBtn.textContent = "Tentar reproduzir novamente ❤️";
  }
});
