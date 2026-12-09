<script lang="ts">
  import { onMount } from "svelte";
  import { ui } from "../../i18n/ui";
  import type { Locale } from "../../lib/catalog";
  import {
    REPAIR_INSTRUMENTS,
    isCustomRepairService,
    localizedRepairName,
    REPAIR_MAX_NAME_LENGTH,
    REPAIR_MAX_PRICE_THB,
    REPAIR_MAX_DETAIL_LENGTH,
    getRepairSelection,
    repairServiceHref,
  } from "../../lib/repair-guide";

  type Instrument = (typeof REPAIR_INSTRUMENTS)[number];
  type Service = Entry["service"];
  type Entry = import("../../lib/repair-guide").RepairGuideEntry;
  let { lang = "en" } = $props<{ lang?: "en" | "th" }>();
  const instruments: Instrument[] = REPAIR_INSTRUMENTS;
  const locales: Locale[] = ["en", "th", "ja", "zh-CN"];
  const names: Record<Locale, string> = {
    en: "English",
    th: "ไทย",
    ja: "日本語",
    "zh-CN": "简体中文",
  };
  const t = (key: string) =>
    ui[lang][key as keyof typeof ui.en] ||
    ui.en[key as keyof typeof ui.en] ||
    key;
  const say = (en: string, th: string) => (lang === "th" ? th : en);
  let entries = $state<Entry[]>([]),
    instrument = $state<Instrument>("soprano"),
    service = $state<Service>("basic");
  let draft = $state<Entry | null>(null),
    savedSnapshot = $state(""),
    busy = $state(true),
    status = $state(""),
    statusKind = $state<"success" | "error" | "info">("info"),
    conflict = $state(false),
    loaded = $state(false),
    loadFailed = $state(false),
    priceInputValid = $state(true);
  let dirty = $derived(
    Boolean(draft) && JSON.stringify(draft) !== savedSnapshot,
  );
  let priceValid = $derived(
    Boolean(draft) &&
      priceInputValid &&
      (draft!.referencePriceThb === null ||
        (Number.isInteger(draft!.referencePriceThb) &&
          draft!.referencePriceThb! >= 1 &&
          draft!.referencePriceThb! <= REPAIR_MAX_PRICE_THB)),
  );
  let current = $derived(
    entries.find(
      (row) => row.instrument === instrument && row.service === service,
    ) ?? null,
  );
  let serviceEntries = $derived(
    entries.filter((row) => row.instrument === instrument),
  );
  let custom = $derived(isCustomRepairService(service));
  let nameValid = $derived(
    !custom || Object.values(draft?.names ?? {}).some((name) => name.trim()),
  );
  const serviceName = (row: Entry) =>
    localizedRepairName(row.names, lang) ?? t(`booking.${row.service}`);
  let priceText = $derived(
    !current
      ? "—"
      : current.visible === false
        ? say("Hidden from customers", "ซ่อนจากลูกค้า")
        : current.referencePriceThb === null
          ? say(
              "Inspect first · quote required",
              "ต้องตรวจสอบก่อน · แจ้งราคาหลังประเมิน",
            )
          : `${current?.referencePriceThb?.toLocaleString(lang)} THB`,
  );
  function snapshot(entry: Entry) {
    draft = {
      ...entry,
      names: { ...entry.names },
      details: { ...entry.details },
      visible: entry.visible !== false,
    };
    savedSnapshot = JSON.stringify(draft);
    priceInputValid = true;
  }
  function canLeave() {
    return (
      !dirty ||
      confirm(
        say(
          "Discard unsaved repair guide edits?",
          "ละทิ้งการแก้ไขคู่มือซ่อมที่ยังไม่ได้บันทึกหรือไม่",
        ),
      )
    );
  }
  async function load() {
    busy = true;
    status = "";
    loadFailed = false;
    try {
      const response = await fetch("/api/admin/repair-guide", {
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.entries))
        throw Error(data.error || "load_failed");
      entries = data.entries;
      loaded = true;
      selectEntry();
      return true;
    } catch {
      loadFailed = true;
      status = say(
        "Could not load repair guide settings. Try reloading this page.",
        "โหลดการตั้งค่าคู่มือซ่อมไม่สำเร็จ โปรดลองโหลดหน้านี้อีกครั้ง",
      );
      statusKind = "error";
      return false;
    } finally {
      busy = false;
    }
  }
  function changeSelection(event: Event, kind: "instrument" | "service") {
    const select = event.currentTarget as HTMLSelectElement;
    const next = select.value;
    if (dirty && !canLeave()) {
      select.value = kind === "instrument" ? instrument : service;
      return;
    }
    if (kind === "instrument") instrument = next as Instrument;
    else service = next as Service;
    status = "";
    conflict = false;
    selectEntry();
  }
  function selectEntry() {
    const available = entries.filter((row) => row.instrument === instrument);
    const entry =
      available.find((row) => row.service === service) ?? available[0];
    if (entry) {
      service = entry.service;
      snapshot(entry);
    }
  }
  function addService() {
    if (!canLeave()) return;
    service = `custom-${crypto.randomUUID()}`;
    draft = {
      instrument,
      service,
      referencePriceThb: null,
      names: {},
      details: {},
      visible: true,
      version: 0,
    };
    savedSnapshot = "";
    priceInputValid = true;
    conflict = false;
    status = "";
  }
  async function save() {
    if (!draft || busy || !dirty || !nameValid || !priceValid) return;
    busy = true;
    status = "";
    conflict = false;
    try {
      const response = await fetch("/api/admin/repair-guide", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      const data = await response.json();
      if (response.status === 409) {
        conflict = true;
        status = say(
          "Someone saved a newer version. Your edits are still here; load the latest entry before saving again.",
          "มีผู้บันทึกข้อมูลเวอร์ชันใหม่แล้ว การแก้ไขของคุณยังอยู่ โปรดโหลดรายการล่าสุดก่อนบันทึกอีกครั้ง",
        );
        statusKind = "error";
        return;
      }
      if (!response.ok || !data.entry) throw Error(data.error || "save_failed");
      const entry = data.entry as Entry;
      entries = [
        ...entries.filter(
          (row) =>
            !(
              row.instrument === entry.instrument &&
              row.service === entry.service
            ),
        ),
        entry,
      ];
      snapshot(entry);
      status =
        entry.visible === false
          ? say(
              "Saved. This service is hidden from customers and booking.",
              "บันทึกแล้ว รายการนี้ถูกซ่อนจากหน้าลูกค้าและหน้าจอง",
            )
          : say(
              "Saved. This service is visible to customers and in booking.",
              "บันทึกแล้ว รายการนี้แสดงในหน้าลูกค้าและหน้าจอง",
            );
      statusKind = "success";
    } catch {
      status = say(
        "Could not save. Your edits are still here; try again.",
        "บันทึกไม่สำเร็จ การแก้ไขยังอยู่ โปรดลองอีกครั้ง",
      );
      statusKind = "error";
    } finally {
      busy = false;
    }
  }
  async function reloadLatest() {
    if (!canLeave()) return;
    const ok = await load();
    if (!ok) return;
    const entry = entries.find(
      (row) => row.instrument === instrument && row.service === service,
    );
    if (entry) snapshot(entry);
    status = say("Latest version loaded.", "โหลดข้อมูลเวอร์ชันล่าสุดแล้ว");
    statusKind = "info";
  }
  onMount(() => {
    ({ instrument, service } = getRepairSelection(
      new URLSearchParams(window.location.search),
    ));
    void load();
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (dirty) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    addEventListener("beforeunload", onBeforeUnload);
    return () => removeEventListener("beforeunload", onBeforeUnload);
  });
</script>

<section class="repair-guide-editor" aria-labelledby="repair-guide-title">
  <header class="repair-guide-heading">
    <p class="repair-guide-eyebrow">
      {say("Customer facing repair information", "ข้อมูลการซ่อมสำหรับลูกค้า")}
    </p>
    <h1 id="repair-guide-title">{say("Repair guide", "คู่มือการซ่อม")}</h1>
    <p>
      {say(
        "Set customer estimates and descriptions by instrument and service. Add, edit, or hide repair services. Published services use the same reference price on the repair page and in booking.",
        "เพิ่ม แก้ไข หรือซ่อนรายการซ่อม รายการที่เปิดให้ลูกค้าเห็นใช้ราคาอ้างอิงเดียวกันในหน้าบริการซ่อมและหน้าจอง",
      )}
    </p>
    {#if current && current.visible !== false}<a
        class="repair-guide-public-link"
        href={repairServiceHref(lang, { instrument, service })}
        target="_blank"
        rel="noopener"
      >
        {instrument === "other" && !custom
          ? say("View booking estimate", "ดูราคาในหน้าจอง")
          : say("View on Repair Services", "ดูในหน้าบริการซ่อม")}
      </a>{/if}
  </header>
  <div class="repair-guide-card">
    <div class="repair-guide-pickers">
      <label for="repair-guide-instrument">
        {say("Instrument", "เครื่องดนตรี")}<select
          id="repair-guide-instrument"
          value={instrument}
          disabled={!loaded || busy || loadFailed}
          onchange={(event) => changeSelection(event, "instrument")}
        >
          {#each instruments as id}<option value={id}>
              {t(`booking.${id}`)}
            </option>{/each}
        </select>
      </label>
      <label for="repair-guide-service">
        {say("Service tier", "ระดับบริการ")}<select
          id="repair-guide-service"
          value={service}
          disabled={!loaded || busy || loadFailed}
          onchange={(event) => changeSelection(event, "service")}
        >
          {#if custom && !current}<option value={service}>
              {say("New service", "รายการใหม่")}
            </option>{/if}
          {#each serviceEntries as row (row.service)}
            <option value={row.service}>
              {serviceName(row)}{row.visible === false
                ? say(" (hidden)", " (ซ่อน)")
                : ""}
            </option>
          {/each}
        </select>
      </label>
    </div>
    <button
      type="button"
      class="repair-guide-secondary repair-guide-add"
      disabled={!loaded || busy || loadFailed}
      onclick={addService}
    >
      {say("Add repair service", "เพิ่มรายการซ่อม")}
    </button>
    {#if draft}
      <div class="repair-guide-current" aria-live="polite">
        <div>
          <span>{say("Selected service", "บริการที่เลือก")}</span><strong>
            {t(`booking.${instrument}`)} · {localizedRepairName(
              draft.names,
              lang,
            ) ??
              (current
                ? serviceName(current)
                : say("New service", "รายการใหม่"))}
          </strong>
        </div>
        <div>
          <span>
            {say("Current customer estimate", "ราคาโดยประมาณที่แสดงแก่ลูกค้า")}
          </span><strong>{priceText}</strong>
        </div>
      </div>
      <label class="repair-guide-visibility">
        <input type="checkbox" bind:checked={draft.visible} disabled={busy} />
        {say(
          "Show on Repair Services and allow booking",
          "แสดงในหน้าบริการซ่อมและเปิดให้จอง",
        )}
      </label>
      {#if custom}
        <fieldset class="repair-guide-service-names">
          <legend>{say("Service name", "ชื่อรายการซ่อม")}</legend>
          <p class="repair-guide-help">
            {say(
              "Enter at least one language. Untranslated names use an existing name.",
              "ระบุชื่ออย่างน้อยหนึ่งภาษา ภาษาที่เว้นว่างจะใช้ชื่อที่มีอยู่",
            )}
          </p>
          <div class="repair-guide-locales">
            {#each locales as locale}
              <label>
                {names[locale]}
                <input
                  type="text"
                  maxlength={REPAIR_MAX_NAME_LENGTH}
                  value={draft.names?.[locale] ?? ""}
                  disabled={busy}
                  oninput={(event) => {
                    draft!.names = {
                      ...draft!.names,
                      [locale]: event.currentTarget.value,
                    };
                  }}
                />
              </label>
            {/each}
          </div>
        </fieldset>
      {/if}
      <label class="repair-guide-price">
        {say("Reference estimate (THB)", "ราคาอ้างอิง (THB)")}<span
          class="repair-guide-help"
        >
          {say(
            "Blank means inspect for a quote. Otherwise use whole baht from 1 to 10,000,000.",
            "เว้นว่างเพื่อประเมินราคา หรือระบุจำนวนบาทเต็มตั้งแต่ 1 ถึง 10,000,000",
          )}
        </span><input
          type="number"
          min="1"
          max={REPAIR_MAX_PRICE_THB}
          step="1"
          inputmode="numeric"
          placeholder={say(
            "Blank means inspect for a quote",
            "เว้นว่างเพื่อประเมินราคา",
          )}
          value={draft.referencePriceThb ?? ""}
          disabled={busy}
          aria-invalid={!priceValid}
          aria-describedby="repair-guide-price-error"
          oninput={(event) => {
            const input = event.currentTarget as HTMLInputElement;
            priceInputValid = !input.validity.badInput;
            if (priceInputValid) {
              const raw = input.value;
              draft!.referencePriceThb = raw === "" ? null : Number(raw);
            }
          }}
        /><span
          id="repair-guide-price-error"
          class="repair-guide-price-error"
          aria-live="polite"
        >
          {!priceInputValid
            ? say(
                "Enter a whole THB amount, or clear the field for a quote.",
                "ระบุราคาเป็นบาทเต็ม หรือล้างช่องเพื่อให้ประเมินราคา",
              )
            : draft.referencePriceThb !== null && !priceValid
              ? say(
                  "Use a whole number from 1 to 10,000,000 THB, or clear the field for a quote.",
                  "ใช้จำนวนเต็มตั้งแต่ 1 ถึง 10,000,000 บาท หรือล้างช่องเพื่อให้ประเมินราคา",
                )
              : ""}
        </span>
      </label>
      <div class="repair-guide-language-heading">
        <div>
          <h2>{say("Repair description", "รายละเอียดการซ่อม")}</h2>
          <p>
            {say(
              "Write customer friendly copy only. Leave a language blank to use the existing locale fallback.",
              "เขียนข้อความสำหรับลูกค้าเท่านั้น เว้นภาษาว่างเพื่อใช้ข้อความสำรองของภาษานั้น",
            )}
          </p>
        </div>
        <span>{say("Optional · 4 languages", "ไม่บังคับ · 4 ภาษา")}</span>
      </div>
      <div class="repair-guide-locales">
        {#each locales as locale}<label>
            {names[locale]}<textarea
              rows="4"
              maxlength={REPAIR_MAX_DETAIL_LENGTH}
              placeholder={say(
                "What is included in this service?",
                "บริการนี้ครอบคลุมอะไรบ้าง",
              )}
              value={draft.details[locale] ?? ""}
              disabled={busy}
              oninput={(event) => {
                const value = (event.currentTarget as HTMLTextAreaElement)
                  .value;
                draft!.details = { ...draft!.details, [locale]: value };
              }}></textarea><small>
              {(draft.details[locale] ?? "").length}/{REPAIR_MAX_DETAIL_LENGTH}
            </small>
          </label>{/each}
      </div>
    {/if}
    <div class="repair-guide-actions" class:has-draft={dirty}>
      <p
        role="status"
        aria-live="polite"
        class:repair-guide-error={statusKind === "error"}
        class:repair-guide-success={statusKind === "success"}
      >
        {busy && !status ? say("Loading…", "กำลังโหลด…") : status}
      </p>
      {#if conflict}<button
          type="button"
          class="repair-guide-secondary"
          onclick={reloadLatest}
        >
          {say("Load latest version", "โหลดเวอร์ชันล่าสุด")}
        </button>{:else if loadFailed}<button
          type="button"
          class="repair-guide-secondary"
          onclick={() => void load()}
        >
          {say("Retry loading", "ลองโหลดอีกครั้ง")}
        </button>{/if}<button
        type="button"
        class="repair-guide-save"
        disabled={!dirty || !priceValid || !nameValid || busy || loadFailed}
        onclick={save}
      >
        {busy
          ? say("Saving…", "กำลังบันทึก…")
          : say("Save repair guide", "บันทึกคู่มือการซ่อม")}
      </button>
    </div>
  </div>
</section>

<style>
  .repair-guide-editor {
    color: var(--admin-text, #1d1d1f);
  }
  .repair-guide-heading {
    max-width: 850px;
    margin: 0 0 1.5rem;
    text-align: left;
  }
  .repair-guide-heading h1 {
    margin: 0.35rem 0 0.75rem;
  }
  .repair-guide-public-link {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    color: var(--admin-accent);
    text-decoration: underline;
  }
  .repair-guide-heading h1 + p {
    color: var(--admin-muted, #667085);
    line-height: 1.65;
    margin: 0;
  }
  .repair-guide-eyebrow {
    font-size: 0.75rem;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--admin-accent, #0066cc);
    font-weight: 700;
  }
  .repair-guide-card {
    background: var(--admin-surface, #fff);
    border: 1px solid var(--admin-border, #dedee3);
    border-radius: var(--admin-radius, 18px);
    padding: clamp(1rem, 3vw, 2rem);
    box-shadow: 0 12px 32px #17202a0a;
  }
  .repair-guide-pickers {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1rem;
  }
  .repair-guide-editor label {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    font-weight: 600;
  }
  .repair-guide-editor select,
  .repair-guide-editor input,
  .repair-guide-editor textarea {
    width: 100%;
    border: 1px solid var(--admin-border, #dedee3);
    border-radius: 0.65rem;
    padding: 0.75rem;
    background: var(--admin-surface, #fff);
    color: var(--admin-text, #1d1d1f);
    font: inherit;
    min-width: 0;
  }
  .repair-guide-editor select:focus-visible,
  .repair-guide-editor input:focus-visible,
  .repair-guide-editor textarea:focus-visible,
  .repair-guide-editor button:focus-visible {
    outline: 3px solid var(--admin-accent, #0066cc);
    outline-offset: 2px;
  }
  .repair-guide-current {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1rem;
    margin: 1.25rem 0;
    padding: 1rem;
    border-radius: 0.75rem;
    background: var(--admin-bg, #f5f5f7);
  }
  .repair-guide-current div {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    min-width: 0;
  }
  .repair-guide-current span,
  .repair-guide-help {
    font-size: 0.8rem;
    color: var(--admin-muted, #616169);
    font-weight: 400;
  }
  .repair-guide-current strong {
    overflow-wrap: anywhere;
  }
  .repair-guide-add {
    margin-top: 1rem;
  }
  .repair-guide-editor .repair-guide-visibility {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 0.65rem;
    min-height: 44px;
    margin-block: 0.8rem;
  }
  .repair-guide-visibility input[type="checkbox"] {
    width: 18px;
    min-height: 18px;
  }
  .repair-guide-service-names {
    margin-block: 1rem 1.5rem;
  }
  .repair-guide-service-names legend {
    font-weight: 600;
  }
  .repair-guide-service-names p {
    margin: 0.3rem 0 0.8rem;
  }
  .repair-guide-price {
    max-width: 32rem;
  }
  .repair-guide-price input {
    margin-top: 0.25rem;
  }
  .repair-guide-price-error {
    font-size: 0.82rem;
    font-weight: 400;
    color: var(--admin-danger, #a32727);
  }
  .repair-guide-language-heading {
    display: flex;
    justify-content: space-between;
    align-items: end;
    gap: 1rem;
    margin: 1.75rem 0 1rem;
    padding-top: 1.4rem;
    border-top: 1px solid var(--admin-border, #dedee3);
  }
  .repair-guide-language-heading h2 {
    font-size: 1.25rem;
    margin: 0 0 0.3rem;
  }
  .repair-guide-language-heading p {
    margin: 0;
    color: var(--admin-muted, #616169);
    font-size: 0.875rem;
    line-height: 1.5;
  }
  .repair-guide-language-heading > span {
    font-size: 0.75rem;
    white-space: nowrap;
    color: var(--admin-muted, #616169);
  }
  .repair-guide-locales {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1rem;
  }
  .repair-guide-locales textarea {
    resize: vertical;
    min-height: 7rem;
    font-weight: 400;
    line-height: 1.5;
  }
  .repair-guide-locales small {
    text-align: right;
    color: var(--admin-muted, #616169);
    font-weight: 400;
  }
  .repair-guide-actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 0.75rem;
    flex-wrap: wrap;
    margin-top: 1.5rem;
    padding-top: 1rem;
    border-top: 1px solid var(--admin-border, #dedee3);
  }
  .repair-guide-actions.has-draft {
    position: sticky;
    bottom: 0;
    z-index: 2;
    padding-block: 1rem;
    background: var(--admin-surface, #fff);
  }
  .repair-guide-editor :is(input, textarea) {
    scroll-margin-bottom: 7rem;
  }
  .repair-guide-actions p {
    margin: 0 auto 0 0;
    min-height: 1.5rem;
    color: var(--admin-muted, #616169);
    line-height: 1.5;
  }
  .repair-guide-actions .repair-guide-error {
    color: var(--admin-danger, #a32727);
  }
  .repair-guide-actions .repair-guide-success {
    color: #18794e;
  }
  .repair-guide-save,
  .repair-guide-secondary {
    border-radius: 10px;
    padding: 9px 16px;
    font-weight: 500;
    min-height: 42px;
  }
  .repair-guide-save {
    background: var(--admin-accent, #0066cc);
    color: #fff;
    border: 1px solid var(--admin-accent, #0066cc);
  }
  .repair-guide-save:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .repair-guide-secondary {
    border: 1px solid var(--admin-border, #dedee3);
    background: #fff;
    color: var(--admin-text, #1d1d1f);
  }
  @media (max-width: 640px) {
    .repair-guide-pickers,
    .repair-guide-locales,
    .repair-guide-current {
      grid-template-columns: 1fr;
    }
    .repair-guide-language-heading {
      align-items: flex-start;
      flex-direction: column;
    }
    .repair-guide-actions {
      align-items: stretch;
      flex-direction: column;
    }
    .repair-guide-actions p {
      width: 100%;
    }
    .repair-guide-actions button {
      width: 100%;
    }
  }
</style>
