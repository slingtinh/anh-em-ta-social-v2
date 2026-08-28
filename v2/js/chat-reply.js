import { escapeHtml } from "./ui.js";

const REPLY_PREFIX = "↪ Trả lời ";
let replyState = null;

const $ = (selector) => document.querySelector(selector);

function cleanExcerpt(value = "") {
  return String(value).replace(/\s+/g, " ").trim().slice(0, 96);
}

function currentUserName() {
  return document.querySelector("[data-current-user-name]")?.textContent?.trim() || "Bạn";
}

function messageMeta(message) {
  const mine = message.classList.contains("mine");
  const name = mine
    ? currentUserName()
    : message.querySelector(".chat-message-content-v2 > strong")?.textContent?.trim() || "Thành viên";
  const bubble = message.querySelector(".chat-bubble-v2");
  const body = bubble?.querySelector("p")?.textContent?.trim() || "";
  const image = bubble?.querySelector("img");
  return {
    name,
    excerpt: cleanExcerpt(body || (image ? "📷 Ảnh" : "Tin nhắn"))
  };
}

function ensureReplyPreview() {
  const form = $("#chatFormV2");
  if (!form) return null;
  let preview = $("#chatReplyPreviewV2");
  if (preview) return preview;

  preview = document.createElement("div");
  preview.id = "chatReplyPreviewV2";
  preview.className = "chat-reply-preview-v2";
  preview.hidden = true;
  preview.innerHTML = `
    <span class="chat-reply-icon-v2">↩</span>
    <span class="chat-reply-copy-v2"><strong></strong><small></small></span>
    <button type="button" data-chat-reply-cancel-v2 aria-label="Hủy trả lời">×</button>
  `;
  form.insertBefore(preview, form.firstChild);
  preview.querySelector("[data-chat-reply-cancel-v2]")?.addEventListener("click", clearReply);
  return preview;
}

function renderReplyPreview() {
  const preview = ensureReplyPreview();
  if (!preview) return;
  preview.hidden = !replyState;
  if (!replyState) return;
  preview.querySelector("strong").textContent = `Trả lời ${replyState.name}`;
  preview.querySelector("small").textContent = replyState.excerpt;
}

function clearReply() {
  replyState = null;
  renderReplyPreview();
}

function startReply(message) {
  replyState = messageMeta(message);
  renderReplyPreview();
  $("#chatInputV2")?.focus();
}

function enhanceMessageActions(root = document) {
  root.querySelectorAll?.(".chat-message-v2").forEach((message) => {
    const actions = message.querySelector(".chat-message-actions-v2");
    if (!actions || actions.querySelector("[data-chat-reply-v2]")) return;
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.chatReplyV2 = "1";
    button.title = "Trả lời";
    button.setAttribute("aria-label", "Trả lời tin nhắn");
    button.textContent = "↩";
    actions.prepend(button);
  });
}

function enhanceQuotedMessages(root = document) {
  root.querySelectorAll?.(".chat-bubble-v2 p:not([data-reply-rendered-v2])").forEach((paragraph) => {
    const html = paragraph.innerHTML;
    const breakIndex = html.indexOf("<br>");
    if (breakIndex < 0) return;

    const firstHtml = html.slice(0, breakIndex);
    const restHtml = html.slice(breakIndex + 4);
    const decoder = document.createElement("div");
    decoder.innerHTML = firstHtml;
    const firstLine = decoder.textContent || "";
    if (!firstLine.startsWith(REPLY_PREFIX)) return;

    const payload = firstLine.slice(REPLY_PREFIX.length);
    const separator = payload.indexOf(": ");
    if (separator < 0) return;
    const name = payload.slice(0, separator).trim();
    const excerpt = payload.slice(separator + 2).trim();

    paragraph.dataset.replyRenderedV2 = "1";
    paragraph.innerHTML = `
      <span class="chat-quoted-reply-v2">
        <strong>↩ ${escapeHtml(name)}</strong>
        <small>${escapeHtml(excerpt)}</small>
      </span>
      <span class="chat-reply-body-v2">${restHtml}</span>
    `;
  });
}

function enhanceMessages() {
  const container = $("#chatMessagesV2");
  if (!container) return;
  enhanceMessageActions(container);
  enhanceQuotedMessages(container);
}

function prependReplyToInput() {
  if (!replyState) return;
  const input = $("#chatInputV2");
  if (!input) return;

  const header = `${REPLY_PREFIX}${replyState.name}: ${replyState.excerpt}\n`;
  const max = Number(input.maxLength) > 0 ? Number(input.maxLength) : 2000;
  const available = Math.max(0, max - header.length);
  input.value = `${header}${input.value.slice(0, available)}`;
}

function bind() {
  const messages = $("#chatMessagesV2");
  const form = $("#chatFormV2");
  ensureReplyPreview();
  enhanceMessages();

  messages?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-chat-reply-v2]");
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    const message = button.closest(".chat-message-v2");
    if (message) startReply(message);
  });

  form?.addEventListener("submit", () => {
    prependReplyToInput();
    window.setTimeout(clearReply, 0);
  }, true);

  const observer = new MutationObserver(() => enhanceMessages());
  if (messages) observer.observe(messages, { childList: true, subtree: true });

  window.addEventListener("hashchange", clearReply);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && replyState) clearReply();
  });
}

bind();
