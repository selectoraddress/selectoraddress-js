export type GeoPrecision =
  | "NONE"
  | "COMMUNE"
  | "QUARTIER"
  | "STREET"
  | "USER_PIN"
  | "VERIFIED_PARCEL";

export interface Unit {
  id: string;
  parent_id: string | null;
  type: string;
  name: string;
  aliases: string[];
  latitude: number | null;
  longitude: number | null;
  geo_precision: GeoPrecision;
  geo_source: string | null;
  geo_accuracy_m: number | null;
  status: "ACTIVE" | "PENDING_REVIEW" | "REJECTED";
  is_custom: boolean;
  created_at: string;
}

export interface UnitList {
  items: Unit[];
  has_more: boolean;
}

export interface FetchChildrenParams {
  parentId?: string;
  /** Profil de hiérarchie, par exemple pour sauter le niveau DISTRICT. */
  profileCode?: string;
  /** Renvoie tous les descendants de ce type, quelle que soit la profondeur. */
  targetType?: string;
  /** Recherche tolérante aux fautes de frappe. */
  q?: string;
  limit?: number;
  signal?: AbortSignal;
}

export interface ManualUnitInput {
  parentId: string;
  type: string;
  name: string;
  latitude?: number;
  longitude?: number;
  accuracyM?: number;
}

export class SelectorAddressError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "SelectorAddressError";
  }
}

export class SelectorAddressClient {
  readonly #baseUrl: string;
  readonly #apiKey: string;

  constructor(options: { baseUrl: string; apiKey: string }) {
    this.#baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.#apiKey = options.apiKey;
  }

  fetchChildren(params: FetchChildrenParams = {}): Promise<UnitList> {
    const query = new URLSearchParams();
    if (params.parentId) query.set("parent_id", params.parentId);
    if (params.profileCode) query.set("profile_code", params.profileCode);
    if (params.targetType) query.set("target_type", params.targetType);
    if (params.q) query.set("q", params.q);
    if (params.limit !== undefined) query.set("limit", String(params.limit));
    return this.#request<UnitList>(`/v1/units/children?${query}`, { signal: params.signal ?? null });
  }

  /** Propose une unité absente. Elle reste PENDING_REVIEW jusqu'à sa modération. */
  submitManualUnit(input: ManualUnitInput): Promise<Unit> {
    return this.#request<Unit>("/v1/units/manual", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        parent_id: input.parentId,
        type: input.type,
        name: input.name,
        latitude: input.latitude,
        longitude: input.longitude,
        accuracy_m: input.accuracyM,
      }),
    });
  }

  async #request<T>(path: string, init: RequestInit & { headers?: Record<string, string> }): Promise<T> {
    const response = await fetch(this.#baseUrl + path, {
      ...init,
      headers: { ...init.headers, "X-API-Key": this.#apiKey },
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as {
        error?: { code?: string; message?: string };
      } | null;
      throw new SelectorAddressError(
        response.status,
        body?.error?.code ?? "http_error",
        body?.error?.message ?? `HTTP ${response.status}`,
      );
    }
    return (await response.json()) as T;
  }
}

export interface AddressChangeDetail {
  /** Unités choisies, de la plus large à la plus précise. */
  path: Unit[];
  /** Dernière unité choisie, ou null si la sélection est vide. */
  unit: Unit | null;
}

const MANUAL_TYPES: ReadonlyArray<readonly [type: string, label: string]> = [
  ["AVENUE", "Avenue"],
  ["QUARTIER", "Quartier"],
];

const STYLE = `
  :host { display: block; font: inherit; }
  .stack, form { display: grid; gap: .5rem; }
  form[hidden] { display: none; }
  select, input, button { font: inherit; padding: .5rem; width: 100%; box-sizing: border-box; }
  .link { background: none; border: 0; padding: 0; text-align: start; text-decoration: underline; cursor: pointer; }
  [role="status"]:empty { display: none; }
`;

// Next.js et autres rendus serveur importent ce module sans DOM.
const ElementBase = (
  typeof HTMLElement === "undefined" ? class {} : HTMLElement
) as typeof HTMLElement;

/**
 * `<selector-address api-url="..." api-key="..." profile="CD_NO_DISTRICT" root-id="...">`
 *
 * Émet `selector-address:change` (`CustomEvent<AddressChangeDetail>`) à chaque choix.
 */
export class SelectorAddressElement extends ElementBase {
  static readonly observedAttributes = ["api-url", "api-key", "profile", "root-id"];

  #path: Unit[] = [];
  /** Invalide les réponses arrivées après un nouveau choix. */
  #generation = 0;
  #levels!: HTMLDivElement;
  #status!: HTMLDivElement;
  #form!: HTMLFormElement;
  #toggle!: HTMLButtonElement;

  connectedCallback(): void {
    if (!this.shadowRoot) this.#build();
    this.#reset();
  }

  attributeChangedCallback(_name: string, before: string | null, after: string | null): void {
    if (this.isConnected && this.shadowRoot && before !== after) this.#reset();
  }

  get value(): AddressChangeDetail {
    return { path: [...this.#path], unit: this.#path.at(-1) ?? null };
  }

  get #client(): SelectorAddressClient {
    return new SelectorAddressClient({
      baseUrl: this.getAttribute("api-url") ?? "http://localhost:8080",
      apiKey: this.getAttribute("api-key") ?? "",
    });
  }

  get #currentParentId(): string | undefined {
    return this.#path.at(-1)?.id ?? this.getAttribute("root-id") ?? undefined;
  }

  #build(): void {
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>${STYLE}</style>
      <div class="stack">
        <div class="stack" part="levels"></div>
        <button type="button" class="link" part="manual-toggle" aria-expanded="false">Je ne vois pas mon avenue/quartier</button>
        <form part="manual-form" hidden>
          <select name="type" aria-label="Type de lieu"></select>
          <input name="name" aria-label="Nom du lieu" placeholder="Nom" maxlength="200" required>
          <button type="submit">Proposer ce lieu</button>
        </form>
        <div role="status"></div>
      </div>`;
    this.#levels = root.querySelector<HTMLDivElement>('[part="levels"]')!;
    this.#status = root.querySelector<HTMLDivElement>('[role="status"]')!;
    this.#form = root.querySelector("form")!;
    this.#toggle = root.querySelector<HTMLButtonElement>('[part="manual-toggle"]')!;

    const types = this.#form.querySelector("select")!;
    for (const [type, label] of MANUAL_TYPES) types.add(new Option(label, type));
    this.#toggle.addEventListener("click", () => this.#showForm(this.#form.hidden));
    this.#form.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.#submitManual();
    });
  }

  #reset(): void {
    this.#path = [];
    this.#levels.replaceChildren();
    this.#showForm(false);
    void this.#loadNextLevel();
  }

  #showForm(visible: boolean): void {
    this.#form.hidden = !visible;
    this.#toggle.setAttribute("aria-expanded", String(visible));
  }

  async #loadNextLevel(): Promise<void> {
    const generation = ++this.#generation;
    const depth = this.#path.length;
    this.#status.textContent = "Chargement…";
    try {
      const { items } = await this.#client.fetchChildren({
        parentId: this.#currentParentId,
        profileCode: this.getAttribute("profile") ?? undefined,
        limit: 1000,
      });
      if (generation !== this.#generation) return;
      this.#status.textContent = "";
      if (items.length > 0) this.#addLevel(items, depth);
    } catch {
      if (generation !== this.#generation) return;
      this.#status.textContent = "Impossible de charger les adresses.";
    }
  }

  #addLevel(units: Unit[], depth: number): void {
    const select = document.createElement("select");
    const label = [...new Set(units.map((unit) => unit.type))].join(" / ");
    select.setAttribute("aria-label", label);
    select.add(new Option(`${label} : choisir…`, ""));
    for (const unit of units) select.add(new Option(unit.name, unit.id));
    select.addEventListener("change", () => {
      const chosen = units.find((unit) => unit.id === select.value);
      while (select.nextSibling) select.nextSibling.remove();
      this.#path = this.#path.slice(0, depth);
      if (chosen) {
        this.#path.push(chosen);
        void this.#loadNextLevel();
      } else {
        this.#generation++;
        this.#status.textContent = "";
      }
      this.#emitChange();
    });
    this.#levels.append(select);
  }

  async #submitManual(): Promise<void> {
    const parentId = this.#currentParentId;
    if (!parentId) {
      this.#status.textContent = "Choisissez d'abord la zone qui contient ce lieu.";
      return;
    }
    const data = new FormData(this.#form);
    const button = this.#form.querySelector("button")!;
    const generation = ++this.#generation;
    button.disabled = true;
    try {
      const unit = await this.#client.submitManualUnit({
        parentId,
        type: String(data.get("type")),
        name: String(data.get("name")),
      });
      if (generation !== this.#generation) return;
      // Remplace la liste du niveau suivant par le lieu proposé.
      while (this.#levels.childElementCount > this.#path.length) this.#levels.lastChild!.remove();
      const depth = this.#path.length;
      this.#addLevel([unit], depth);
      (this.#levels.lastChild as HTMLSelectElement).value = unit.id;
      this.#path.push(unit);
      this.#form.reset();
      this.#showForm(false);
      this.#status.textContent = "Merci, ce lieu sera vérifié par notre équipe.";
      this.#emitChange();
    } catch {
      if (generation !== this.#generation) return;
      this.#status.textContent = "L'envoi a échoué. Réessayez.";
    } finally {
      button.disabled = false;
    }
  }

  #emitChange(): void {
    this.dispatchEvent(
      new CustomEvent<AddressChangeDetail>("selector-address:change", {
        detail: this.value,
        bubbles: true,
        composed: true,
      }),
    );
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "selector-address": SelectorAddressElement;
  }
  interface HTMLElementEventMap {
    "selector-address:change": CustomEvent<AddressChangeDetail>;
  }
}

if (typeof customElements !== "undefined" && !customElements.get("selector-address")) {
  customElements.define("selector-address", SelectorAddressElement);
}
