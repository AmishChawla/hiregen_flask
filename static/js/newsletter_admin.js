const newsletterPage = document.querySelector("[data-newsletter-page]");
const notice = document.querySelector("#newsletter-notice");
const base = newsletterPage.dataset.base;
const dataUrl = `${base}data`;

async function newsletterRequest(url, method = "GET", data) {
    const response = await fetch(url, {
        method,
        headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": newsletterPage.dataset.csrf
        },
        body: data === undefined ? undefined : JSON.stringify(data)
    });
    if (response.status === 204) return;
    const result = await response.json();
    if (!response.ok) {
        const detail = result.detail;
        const message = Array.isArray(detail) ? detail.map(error => error.msg).join(" ") : detail;
        throw new Error(message || "The request failed.");
    }
    return result;
}

function showError(error) {
    notice.textContent = error.message || "The request failed.";
    notice.hidden = false;
    notice.focus();
}

const confirmation = document.querySelector("#newsletter-confirm");

function confirmAction(title, description, actionLabel) {
    confirmation.querySelector("h2").textContent = title;
    confirmation.querySelector("[data-confirm-description]").textContent = description;
    confirmation.querySelector("[data-confirm-action]").textContent = actionLabel;
    confirmation.returnValue = "";
    return new Promise(resolve => {
        confirmation.addEventListener("close", () => resolve(confirmation.returnValue === "confirm"), { once: true });
        confirmation.showModal();
    });
}

const search = document.querySelector("#newsletter-search");
const filter = document.querySelector("#newsletter-filter");

function filterNewsletters() {
    const query = search.value.trim().toLowerCase();
    let visible = 0;
    for (const row of newsletterPage.querySelectorAll("[data-newsletter-row]")) {
        const text = [...row.querySelectorAll("[data-search-title],[data-search-subject]")]
            .map(element => element.textContent.toLowerCase()).join(" ");
        row.hidden = !text.includes(query) || (filter.value !== "" && row.dataset.locked !== filter.value);
        if (!row.hidden) visible += 1;
    }
    document.querySelector("#newsletter-empty-search").hidden = visible !== 0;
    document.querySelector("#newsletter-search-count").textContent = visible ? `${visible} matching newsletters` : "";
}

if (search) {
    search.addEventListener("input", filterNewsletters);
    filter.addEventListener("change", filterNewsletters);
}

for (const button of newsletterPage.querySelectorAll("[data-action]")) {
    button.addEventListener("click", async () => {
        const { action, id, locked } = button.dataset;
        if (action === "delete" && !await confirmAction(
            "Delete newsletter?", `“${button.dataset.title}” will be removed from your saved newsletters.`, "Delete newsletter"
        )) return;
        button.disabled = true;
        try {
            if (action === "delete") {
                await newsletterRequest(`${dataUrl}/${id}`, "DELETE");
            } else {
                await newsletterRequest(`${dataUrl}/${id}/lock`, "PATCH", { locked: locked === "true" });
            }
            location.reload();
        } catch (error) {
            showError(error);
            button.disabled = false;
        }
    });
}

const editor = document.querySelector("#newsletter-editor");
if (editor) {
    const form = document.querySelector("#newsletter-form");
    const fallback = form.elements.body;
    const saved = JSON.parse(document.querySelector("#saved-newsletter").textContent);
    let quill;
    if (window.Quill) {
        quill = new Quill(editor, {
            theme: "snow",
            placeholder: "Write your newsletter…",
            modules: { toolbar: [
                [{ header: [1, 2, 3, false] }], ["bold", "italic", "underline", "strike"],
                [{ list: "ordered" }, { list: "bullet" }], ["blockquote", "link"], ["clean"]
            ] }
        });
        quill.root.setAttribute("aria-labelledby", "body-label");
        if (saved?.body) {
            quill.clipboard.dangerouslyPasteHTML(saved.body, "silent");
            quill.blur();
        }
        fallback.hidden = true;
    } else {
        editor.hidden = true;
        document.querySelector("#editor-fallback").hidden = false;
    }
    function currentBody() {
        if (!quill) return fallback.value;
        quill.update("silent");
        return quill.getSemanticHTML(0, quill.getLength());
    }
    const dialog = document.querySelector("#newsletter-preview");
    const frame = dialog.querySelector("iframe");
    const emptyPreview = dialog.querySelector("[data-preview-empty]");
    const attachment = form.elements.attachment;
    const save = document.querySelector("#newsletter-save");

    const previewButton = document.querySelector("#show-preview");
    const previewStatus = dialog.querySelector("[data-preview-status]");
    const deviceButtons = dialog.querySelectorAll("[data-width]");
    let previewTimer;
    let previewRevision = 0;

    function refreshPreview(delay = 0) {
        clearTimeout(previewTimer);
        const revision = ++previewRevision;
        dialog.querySelector("[data-preview-subject]").textContent = form.elements.subject.value.trim() || "No subject yet";
        dialog.querySelector("[data-preview-attachment]").textContent = attachment.files[0]?.name ||
            (form.elements.remove_attachment?.checked ? "" : saved?.attachment_name || "");
        const body = currentBody();
        const content = document.createElement("template");
        content.innerHTML = body;
        const hasContent = Boolean(content.content.textContent.trim() || content.content.querySelector("img[src], hr"));
        emptyPreview.hidden = hasContent;
        frame.hidden = !hasContent || !frame.hasAttribute("srcdoc");
        for (const toggle of deviceButtons) toggle.disabled = !hasContent;
        previewStatus.textContent = hasContent ? "Updating preview…" : "";
        if (!hasContent) {
            frame.removeAttribute("srcdoc");
            return;
        }
        previewTimer = setTimeout(async () => {
            try {
                const result = await newsletterRequest(`${dataUrl}/preview`, "POST", { body });
                if (revision !== previewRevision) return;
                frame.srcdoc = result.html;
                frame.hidden = false;
                previewStatus.textContent = "";
            } catch (error) {
                if (revision !== previewRevision) return;
                previewStatus.textContent = error.message || "Could not update the preview.";
            }
        }, delay);
    }

    function setPreviewOpen(open) {
        dialog.hidden = !open;
        previewButton.setAttribute("aria-expanded", String(open));
        if (open) {
            refreshPreview();
            dialog.scrollIntoView({ block: "start" });
        } else {
            clearTimeout(previewTimer);
            previewRevision += 1;
            previewButton.focus();
        }
    }

    previewButton.addEventListener("click", () => setPreviewOpen(dialog.hidden));
    dialog.querySelector("[data-close-preview]").addEventListener("click", () => setPreviewOpen(false));

    function updateOpenPreview() {
        if (!dialog.hidden) refreshPreview(200);
    }

    if (quill) quill.on("text-change", updateOpenPreview);
    else fallback.addEventListener("input", updateOpenPreview);
    form.elements.subject.addEventListener("input", updateOpenPreview);
    attachment.addEventListener("change", updateOpenPreview);
    form.elements.remove_attachment?.addEventListener("change", updateOpenPreview);

    for (const button of dialog.querySelectorAll("[data-width]")) {
        button.addEventListener("click", () => {
            frame.style.width = button.dataset.width;
            for (const toggle of deviceButtons) {
                toggle.setAttribute("aria-pressed", String(toggle === button));
            }
        });
    }

    form.addEventListener("submit", async event => {
        event.preventDefault();
        save.disabled = true;
        save.textContent = "Saving…";
        try {
            const file = attachment.files[0];
            if (file && file.size > 5 * 1024 * 1024) throw new Error("Choose an attachment up to 5 MB.");
            const entry = {
                title: form.elements.title.value,
                subject: form.elements.subject.value,
                description: form.elements.description.value,
                body: currentBody(),
                audiences: new FormData(form).getAll("audiences"),
                remove_attachment: !!form.elements.remove_attachment?.checked
            };
            if (file) {
                const encoded = await new Promise((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(reader.result.split(",")[1]);
                    reader.onerror = () => reject(new Error("Could not read the attachment."));
                    reader.readAsDataURL(file);
                });
                entry.attachment_name = file.name;
                entry.attachment_data = encoded;
            }
            const result = await newsletterRequest(saved ? `${dataUrl}/${saved.id}` : dataUrl, saved ? "PUT" : "POST", entry);
            location.assign(`${base}${result.id}/edit`);
        } catch (error) {
            showError(error);
            save.disabled = false;
            save.textContent = "Save newsletter";
        }
    });

    const sendForm = document.querySelector("#newsletter-send");
    if (sendForm) {
        for (const input of form.elements) input.addEventListener("input", markUnsaved);
        if (quill) quill.on("text-change", markUnsaved);

        function markUnsaved() {
            sendForm.querySelector("button").disabled = true;
            document.querySelector("#send-help").textContent = "Save your changes before sending.";
        }

        sendForm.addEventListener("submit", async event => {
            event.preventDefault();
            const button = sendForm.querySelector("button");
            const audiences = saved.audiences;
            if (!audiences.length) return showError(new Error("Select at least one audience."));
            button.disabled = true;
            try {
                const sample = await newsletterRequest(`${dataUrl}/audience`, "POST", { audiences });
                const prompt = sample.recipient
                    ? `${sample.audience_count} matching accounts. This test will send one email to ${sample.recipient}.`
                    : `This newsletter will go to ${sample.total} real email addresses in your selected audience.`;
                if (!await confirmAction(sample.recipient ? "Send a test email?" : "Send newsletter?", prompt, sample.recipient ? "Send test email" : "Send to real recipients")) {
                    button.disabled = false;
                    return;
                }
                const result = await newsletterRequest(`${dataUrl}/${saved.id}/send`, "POST", { audiences });
                location.assign(`${base}sends/${result.id}`);
            } catch (error) {
                showError(error);
                button.disabled = false;
            }
        });
    }
}

const resultPanel = document.querySelector("#newsletter-result");
if (resultPanel?.dataset.status === "sending") {
    const refresh = async () => {
        try {
            const result = await newsletterRequest(`${dataUrl}/sends/${resultPanel.dataset.id}`);
            const processed = result.sent + result.failed;
            resultPanel.querySelector("progress").value = processed;
            resultPanel.querySelector("[data-processed]").textContent = `${processed} of ${result.total} processed`;
            resultPanel.querySelector("[data-accepted]").textContent = result.sent;
            resultPanel.querySelector("[data-failed]").textContent = result.failed;
            resultPanel.querySelector("[role=status]").textContent =
                `${result.sent} of ${result.total} accepted by the email provider. ${result.failed} failed.`;
            if (result.status !== "sending") location.reload();
            else setTimeout(refresh, 2000);
        } catch (error) {
            showError(error);
            setTimeout(refresh, 5000);
        }
    };
    setTimeout(refresh, 2000);
}
