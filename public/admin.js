
const form = document.querySelector("#uploadForm");
const fileInput = document.querySelector("#video");
const fileLabel = document.querySelector("#fileLabel");
const result = document.querySelector("#result");
const errorBox = document.querySelector("#error");
const submitBtn = document.querySelector("#submitBtn");

fileInput.addEventListener("change", () => {
  fileLabel.textContent =
    fileInput.files[0]?.name || "Escolha um vídeo para enviar";
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  result.classList.add("hidden");
  errorBox.classList.add("hidden");

  const file = fileInput.files[0];

  if (!file) {
    return showError("Selecione um vídeo.");
  }

  if (!file.type.startsWith("video/")) {
    return showError("O arquivo selecionado não parece ser um vídeo.");
  }

  const data = new FormData();
  data.append("video", file);

  submitBtn.disabled = true;
  submitBtn.textContent = "Enviando e otimizando vídeo...";

  try {
    const response = await fetch("/api/upload", {
      method: "POST",
      headers: {
        "x-admin-password": document.querySelector("#password").value
      },
      body: data
    });

    const payload = await response.json();

    if (!response.ok) {
      throw new Error(
        payload.error || "Não foi possível processar o vídeo."
      );
    }

    result.innerHTML = `
      <div class="success-title">
        ✓ Surpresa preparada com sucesso!
      </div>

      <p class="muted">
        ${escapeHtml(payload.originalName)}
      </p>

      <div class="link-row">
        <input
          id="generatedLink"
          readonly
          value="${escapeHtml(payload.link)}"
        >

        <button
          id="copyBtn"
          type="button"
          class="copy"
        >
          Copiar
        </button>
      </div>

      <p class="tiny">
        Vídeo convertido para MP4 otimizado.
        Link válido por 24 horas e de visualização única.
      </p>
    `;

    result.classList.remove("hidden");

    document.querySelector("#copyBtn").addEventListener(
      "click",
      async () => {
        const copyBtn = document.querySelector("#copyBtn");

        try {
          await navigator.clipboard.writeText(payload.link);
          copyBtn.textContent = "Copiado!";
        } catch {
          const linkInput = document.querySelector("#generatedLink");
          linkInput.select();

          const copied = document.execCommand("copy");
          copyBtn.textContent = copied ? "Copiado!" : "Copie o link";
        }
      }
    );

    form.reset();
    fileLabel.textContent = "Escolha um vídeo para enviar";

  } catch (err) {
    showError(err.message);

  } finally {
    submitBtn.disabled = false;
    submitBtn.innerHTML = 'Enviar vídeo e gerar link <span>↗</span>';
  }
});

function showError(message) {
  errorBox.textContent = message;
  errorBox.classList.remove("hidden");
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}
