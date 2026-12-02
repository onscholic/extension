import type { Selector } from './anchoring/types';
import type { AnnotationData } from './sidebar';
import { HIGHLIGHT_COLORS } from './sidebar';
import { CONFIG } from './config';
import { canonicalAnnotationUrl } from './url';

export interface AnnotationPopupCallbacks {
  onSave: (annotation: AnnotationData) => void;
  onCancel: () => void;
}

/** In-page composer used after selecting text. */
export class AnnotationPopup {
  private host: HTMLElement | null = null;
  private callbacks: AnnotationPopupCallbacks;

  constructor(callbacks: AnnotationPopupCallbacks) {
    this.callbacks = callbacks;
  }

  show(rect: DOMRect, quoteText: string, selectors: Selector[], isAuthenticated: boolean, url?: string, imageData?: string): void {
    this.hide();

    this.host = document.createElement('scholic-annotation-popup-host');
    this.host.style.cssText = 'position:fixed;z-index:2147483647;';
    const shadow = this.host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = `
      .popup { width: min(520px, calc(100vw - 24px)); max-height: calc(100dvh - 24px); overflow-y: auto; scrollbar-width: none;
        padding: 22px; box-sizing: border-box; background: #171717; color: #eee;
        border: 1px solid rgba(255,255,255,.13); border-radius: 12px; box-shadow: 0 14px 40px rgba(0,0,0,.42);
        font: 14px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; }
      .popup::-webkit-scrollbar { display: none; }
      .quote { white-space: pre-wrap; overflow-wrap: anywhere; margin-bottom: 14px; padding: 10px 12px; border-left: 3px solid #6EB781;
        background: rgba(110,183,129,.10); color: #bbb; line-height: 1.5; }
      .image-preview { display:block; max-width:100%; max-height:240px; object-fit:contain; margin-bottom:14px; border-radius:8px; }
      textarea { width: 100%; min-height: 130px; resize: vertical; box-sizing: border-box; padding: 10px 11px;
        border: 1px solid rgba(255,255,255,.14); border-radius: 8px; outline: none; background: #222; color: #fff; font: inherit; }
      textarea:focus { border-color: rgba(110,183,129,.7); }
      .note-wrap { position: relative; }
      .mentions { display:none; position:absolute; z-index:3; top:100%; left:0; right:0; max-height:180px; overflow:auto;
        background:#252525; border:1px solid #555; border-radius:8px; box-shadow:0 12px 28px #0008; }
      .mentions.show { display:block; }
      .mentions button { display:block; width:100%; padding:9px 12px; border:0; background:transparent; color:#eee; text-align:left; cursor:pointer; }
      .mentions button.active,.mentions button:hover { background:#345a3d; }
      .mentions p { padding:10px 12px; margin:0; color:#aaa; }
      .collection { width:100%; margin-top:12px; padding:9px 10px; border:1px solid #555; border-radius:8px; background:#222; color:#eee; font:inherit; }
      .row { display:flex; align-items:center; gap:7px; margin-top:10px; }
      .label { color:#888; font-size:11px; margin-right:2px; }
      .swatch { width:17px; height:17px; padding:0; border:1px solid rgba(255,255,255,.2); border-radius:50%; cursor:pointer; }
      .swatch.active { outline:2px solid #fff; outline-offset:2px; }
      .privacy { margin-left:auto; border:0; background:transparent; color:#aaa; cursor:pointer; font:inherit; font-size:11px; }
      .actions { display:flex; justify-content:flex-end; gap:8px; margin-top:12px; }
      button.action { border:0; border-radius:7px; padding:9px 14px; cursor:pointer; font:600 13px inherit; }
      .cancel { color:#aaa; background:transparent; } .save { color:#fff; background:#6EB781; }
      .login { line-height:1.45; color:#bbb; } .login strong { display:block; color:#fff; margin-bottom:5px; }
      .login button { width:100%; margin-top:12px; border:0; border-radius:7px; padding:8px; color:#fff; background:#6EB781; cursor:pointer; font-weight:600; }
    `;
    shadow.appendChild(style);

    const popup = document.createElement('div');
    popup.className = 'popup';
    if (!isAuthenticated) {
      popup.innerHTML = `<div class="login"><strong>Sign in to annotate</strong>Save highlights and join the conversation with Scholic.<button type="button">Sign in to Scholic</button></div>`;
      popup.querySelector('button')?.addEventListener('click', () => {
        window.open(`${CONFIG.WEB_URL}/auth/extension-login?extId=${chrome.runtime.id}`, '_blank');
        this.hide();
      });
      shadow.appendChild(popup);
      this.mount(rect, popup);
      return;
    }

    let selectedColor = HIGHLIGHT_COLORS[0].hex;
    let isPrivate = false;
    popup.innerHTML = `
      ${imageData ? '<img class="image-preview" alt="Selected screenshot" />' : `<div class="quote">${this.escapeHtml(quoteText)}</div>`}
      <div class="note-wrap"><textarea placeholder="Add your thoughts... Type @ to mention someone" maxlength="5000" autofocus></textarea><div class="mentions" role="listbox"></div></div>
      ${imageData ? '' : `<div class="row"><span class="label">Color</span>${HIGHLIGHT_COLORS.map((color, index) =>
        `<button type="button" class="swatch${index === 0 ? ' active' : ''}" data-color="${color.hex}" style="background:${color.hex}" title="${color.name}"></button>`).join('')}
        <button type="button" class="privacy">🌐 Public</button>
      </div>`}
      ${imageData ? '<div class="row"><button type="button" class="privacy">🌐 Public</button></div>' : ''}
      <select class="collection" aria-label="Collection"><option value="0">No collection</option></select>
      <div class="actions"><button type="button" class="action cancel">Cancel</button><button type="button" class="action save">Save</button></div>
    `;
    if (imageData) (popup.querySelector('.image-preview') as HTMLImageElement).src = imageData;
    const textarea = popup.querySelector('textarea') as HTMLTextAreaElement;
    this.attachMentions(textarea, popup.querySelector('.mentions') as HTMLElement);
    const collection = popup.querySelector('.collection') as HTMLSelectElement;
    const host = this.host;
    chrome.runtime.sendMessage({ type: 'FETCH_COLLECTIONS', data: { limit: 100, offset: 0 } }).then((response) => {
      if (this.host !== host || !Array.isArray(response?.collections)) return;
      for (const item of response.collections) {
        const option = document.createElement('option');
        option.value = String(item.id);
        option.textContent = `${item.title}${item.isPrivate ? ' (private)' : ''}`;
        collection.appendChild(option);
      }
    }).catch(() => {});
    popup.querySelectorAll<HTMLButtonElement>('.swatch').forEach((button) => button.addEventListener('click', () => {
      popup.querySelector('.swatch.active')?.classList.remove('active');
      button.classList.add('active');
      selectedColor = button.dataset.color || selectedColor;
    }));
    const privacy = popup.querySelector('.privacy') as HTMLButtonElement;
    privacy.addEventListener('click', () => {
      isPrivate = !isPrivate;
      privacy.textContent = isPrivate ? '🔒 Private' : '🌐 Public';
    });
    const cancel = () => { this.hide(); this.callbacks.onCancel(); };
    popup.querySelector('.cancel')?.addEventListener('click', cancel);
    popup.querySelector('.save')?.addEventListener('click', () => {
      const save = popup.querySelector('.save') as HTMLButtonElement;
      save.disabled = true;
      this.hide();
      this.callbacks.onSave({
        url: url || canonicalAnnotationUrl(window.location.href),
        quoteText: imageData ? 'Screenshot' : quoteText,
        text: textarea.value,
        selectors: imageData ? [] : selectors,
        isPrivate,
        type: imageData ? 'image' : 'text',
        image: imageData,
        highlightColor: selectedColor,
        linkPreviewImageMode: 'default',
        collectionId: Number(collection.value) || undefined,
      });
    });
    textarea.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !(popup.querySelector('.mentions') as HTMLElement).classList.contains('show')) { event.preventDefault(); event.stopPropagation(); cancel(); }
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault(); (popup.querySelector('.save') as HTMLButtonElement).click();
      }
    });
    shadow.appendChild(popup);
    this.mount(rect, popup);
    setTimeout(() => textarea.focus(), 0);
  }

  showImage(rect: DOMRect, imageData: string, isAuthenticated: boolean, url?: string): void {
    this.show(rect, 'Screenshot', [], isAuthenticated, url, imageData);
  }

  hide(): void {
    this.host?.remove();
    this.host = null;
  }

  private mount(rect: DOMRect, popup: HTMLElement): void {
    document.body.appendChild(this.host!);
    const width = popup.offsetWidth;
    const left = Math.max(12, Math.min(rect.left + rect.width / 2 - width / 2,
      window.innerWidth - width - 12));
    this.host!.style.left = `${left}px`;
    this.host!.style.top = '-10000px';
    const height = popup.offsetHeight;
    this.host!.style.top = rect.bottom + height + 12 < window.innerHeight
      ? `${rect.bottom + 8}px`
      : `${Math.max(12, rect.top - height - 8)}px`;
  }

  private attachMentions(input: HTMLTextAreaElement, dropdown: HTMLElement): void {
    type User = { username: string; firstName?: string; lastName?: string };
    let users: User[] = [];
    let active = 0;
    let request = 0;
    let timer: number | undefined;
    const matchAtCursor = () => {
      const cursor = input.selectionStart;
      const match = input.value.slice(0, cursor).match(/(^|\s)@([A-Za-z0-9_]{0,30})$/);
      return match ? { query: match[2], start: cursor - match[2].length - 1, end: cursor } : null;
    };
    const close = () => { dropdown.classList.remove('show'); dropdown.innerHTML = ''; users = []; };
    const choose = (user: User) => {
      const match = matchAtCursor();
      if (!match) return;
      input.value = `${input.value.slice(0, match.start)}@${user.username} ${input.value.slice(match.end)}`;
      const cursor = match.start + user.username.length + 2;
      input.focus(); input.setSelectionRange(cursor, cursor);
      close();
    };
    const render = () => {
      dropdown.innerHTML = users.length ? '' : '<p>No matching users</p>';
      users.forEach((user, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = `@${user.username}${user.firstName ? ` · ${user.firstName} ${user.lastName || ''}` : ''}`;
        button.className = index === active ? 'active' : '';
        button.addEventListener('mousedown', event => { event.preventDefault(); choose(user); });
        dropdown.appendChild(button);
      });
      dropdown.classList.add('show');
    };
    const refresh = () => {
      const match = matchAtCursor();
      const current = ++request;
      if (timer) clearTimeout(timer);
      if (!match) { close(); return; }
      dropdown.innerHTML = '<p>Finding people…</p>';
      dropdown.classList.add('show');
      timer = window.setTimeout(async () => {
        try {
          const response = await chrome.runtime.sendMessage({ type: 'SEARCH_USERS', data: { query: match.query } });
          if (current !== request || !matchAtCursor()) return;
          users = Array.isArray(response?.users) ? response.users : [];
          active = 0; render();
        } catch { if (current === request) close(); }
      }, match.query ? 180 : 0);
    };
    input.addEventListener('input', refresh);
    input.addEventListener('click', refresh);
    input.addEventListener('blur', () => window.setTimeout(close, 140));
    input.addEventListener('keydown', event => {
      if (!dropdown.classList.contains('show')) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return; }
      if (!users.length) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault(); active = (active + (event.key === 'ArrowDown' ? 1 : -1) + users.length) % users.length; render();
      } else if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault(); event.stopPropagation(); choose(users[active]);
      }
    });
  }

  private escapeHtml(value: string): string {
    const div = document.createElement('div');
    div.textContent = value;
    return div.innerHTML;
  }
}
