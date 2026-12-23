<script lang="ts">
 import BrandLoader from '../ui/BrandLoader.svelte';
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
  import { parseRepairDetails } from "../../lib/repair-details";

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
  const serviceOrder = ["basic", "standard", "overhaul"];
  const serviceRank = (value: string) => {
    const index = serviceOrder.indexOf(value);
    return index === -1 ? serviceOrder.length : index;
  };
  const rowKey = (row: Entry) => `${row.instrument}/${row.service}`;
  let filter = $state<"all" | "hidden" | "visible" | Instrument>("all"),
    toggling = $state(""),
    listStatus = $state(""),
    listStatusKind = $state<"success" | "error">("success");
  let overview = $derived(
    entries
      .filter((row) =>
        filter === "all"
          ? true
          : filter === "hidden"
            ? row.visible === false
            : filter === "visible"
              ? row.visible !== false
              : row.instrument === filter,
      )
      .sort(
        (a, b) =>
          instruments.indexOf(a.instrument) -
            instruments.indexOf(b.instrument) ||
          serviceRank(a.service) - serviceRank(b.service) ||
          serviceName(a).localeCompare(serviceName(b), lang),
      ),
  );
  let hiddenCount = $derived(
    entries.filter((row) => row.visible === false).length,
  );
  const rowPrice = (row: Entry) =>
    row.referencePriceThb === null
      ? say("Quote after inspection", "แจ้งราคาหลังตรวจ")
      : `${row.referencePriceThb.toLocaleString(lang)} THB`;
  const isSelected = (row: Entry) =>
    row.instrument === instrument && row.service === service;
  function editRow(row: Entry) {
    if (!isSelected(row)) {
      if (!canLeave()) return;
      instrument = row.instrument;
      service = row.service;
      status = "";
      conflict = false;
      selectEntry();
      history.replaceState(
        null,
        "",
        "?" + new URLSearchParams({ instrument, service }),
      );
    }
    document
      .getElementById("repair-guide-form")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  async function refreshEntries() {
    const response = await fetch("/api/admin/repair-guide", {
      cache: "no-store",
    });
    const data = await response.json();
    if (response.ok && Array.isArray(data.entries)) entries = data.entries;
  }
  async function deleteRow(row: Entry) {
    if (busy || toggling) return;
    const label = `${t(`booking.${row.instrument}`)} · ${serviceName(row)}`;
    if (isSelected(row) && dirty) {
      listStatus = say(
        `Save or discard your edits to ${label} first.`,
        `โปรดบันทึกหรือยกเลิกการแก้ไข ${label} ก่อน`,
      );
      listStatusKind = "error";
      return;
    }
    if (
      !confirm(
        say(
          `Delete ${label} permanently? This cannot be undone. To keep it but hide it, use the Customers switch instead.`,
          `ลบ ${label} ถาวรหรือไม่ ย้อนกลับไม่ได้ หากแค่ไม่ต้องการให้ลูกค้าเห็น ให้ใช้สวิตช์ "ลูกค้า" แทน`,
        ),
      )
    )
      return;
    toggling = rowKey(row);
    listStatus = "";
    try {
      const response = await fetch("/api/admin/repair-guide", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(row),
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 409) {
        await refreshEntries();
        listStatus = say(
          `${label} was changed elsewhere. The list now shows the latest version; try again.`,
          `${label} ถูกแก้ไขจากที่อื่น รายการแสดงข้อมูลล่าสุดแล้ว โปรดลองอีกครั้ง`,
        );
        listStatusKind = "error";
        return;
      }
      if (!response.ok) throw Error([data.error || "delete_failed", data.dbCode].filter(Boolean).join(" / "));
      const wasSelected = isSelected(row);
      entries = entries.filter((item) => rowKey(item) !== rowKey(row));
      if (wasSelected) {
        status = "";
        conflict = false;
        selectEntry();
      }
      listStatus = say(`${label} was deleted.`, `ลบ ${label} แล้ว`);
      listStatusKind = "success";
    } catch (error) {
      const reason = error instanceof Error ? error.message : "";
      listStatus = say(
        `Could not delete ${label}. Try again.${reason ? ` (${reason})` : ""}`,
        `ลบ ${label} ไม่สำเร็จ โปรดลองอีกครั้ง${reason ? ` (${reason})` : ""}`,
      );
      listStatusKind = "error";
    } finally {
      toggling = "";
    }
  }
  async function toggleVisible(row: Entry) {
    if (busy || toggling) return;
    const label = `${t(`booking.${row.instrument}`)} · ${serviceName(row)}`;
    if (isSelected(row) && dirty) {
      listStatus = say(
        `Save or discard your edits to ${label} first.`,
        `โปรดบันทึกหรือยกเลิกการแก้ไข ${label} ก่อน`,
      );
      listStatusKind = "error";
      return;
    }
    toggling = rowKey(row);
    listStatus = "";
    const visible = row.visible === false;
    try {
      const response = await fetch("/api/admin/repair-guide", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...row, visible }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 409) {
        await refreshEntries();
        listStatus = say(
          `${label} was changed elsewhere. The list now shows the latest version; try again.`,
          `${label} ถูกแก้ไขจากที่อื่น รายการแสดงข้อมูลล่าสุดแล้ว โปรดลองอีกครั้ง`,
        );
        listStatusKind = "error";
        return;
      }
      if (!response.ok || !data.entry) throw Error(data.error || "save_failed");
      const entry = data.entry as Entry;
      entries = entries.map((item) =>
        rowKey(item) === rowKey(entry) ? entry : item,
      );
      if (isSelected(entry)) snapshot(entry);
      listStatus = visible
        ? say(
            `${label} is now visible to customers and in booking.`,
            `${label} แสดงในหน้าลูกค้าและหน้าจองแล้ว`,
          )
        : say(
            `${label} is now hidden from customers and booking.`,
            `${label} ถูกซ่อนจากหน้าลูกค้าและหน้าจองแล้ว`,
          );
      listStatusKind = "success";
    } catch {
      listStatus = say(
        `Could not change ${label}. Try again.`,
        `เปลี่ยนสถานะ ${label} ไม่สำเร็จ โปรดลองอีกครั้ง`,
      );
      listStatusKind = "error";
    } finally {
      toggling = "";
    }
  }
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
      popular: entry.popular === true,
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
      popular: false,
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
  <div class="repair-guide-card repair-guide-overview">
    {#if !loaded && !loadFailed}<BrandLoader label={say("Loading…", "กำลังโหลด…")} />{/if}
    <div class="repair-guide-overview-head">
      <div>
        <h2>{say("All repair services", "รายการซ่อมทั้งหมด")}</h2>
        <p>
          {loaded
            ? say(
                `${entries.length} services · ${hiddenCount} hidden from customers`,
                `${entries.length} รายการ · ซ่อนจากลูกค้า ${hiddenCount} รายการ`,
              )
            : ""}
        </p>
      </div>
      <label class="repair-guide-filter" for="repair-guide-filter">
        {say("Show", "แสดง")}<select
          id="repair-guide-filter"
          bind:value={filter}
          disabled={!loaded}
        >
          <option value="all">{say("All instruments", "ทุกเครื่องดนตรี")}</option>
          <option value="visible">{say("Visible only", "เฉพาะที่แสดง")}</option>
          <option value="hidden">{say("Hidden only", "เฉพาะที่ซ่อน")}</option>
          {#each instruments as id}<option value={id}>
              {t(`booking.${id}`)}
            </option>{/each}
        </select>
      </label>
    </div>
    {#if loaded}
      <div class="repair-guide-table-wrap">
        <table class="repair-guide-table">
          <thead>
            <tr>
              <th scope="col">{say("Instrument", "เครื่องดนตรี")}</th>
              <th scope="col">{say("Service", "บริการ")}</th>
              <th scope="col" class="repair-guide-num">
                {say("Reference price", "ราคาอ้างอิง")}
              </th>
              <th scope="col">{say("Customers", "ลูกค้า")}</th>
              <th scope="col"><span class="sr-only">{say("Edit", "แก้ไข")}</span></th>
            </tr>
          </thead>
          <tbody>
            {#each overview as row (rowKey(row))}
              {@const visible = row.visible !== false}
              {@const label = `${t(`booking.${row.instrument}`)} · ${serviceName(row)}`}
              <tr
                class:is-selected={isSelected(row)}
                class:is-hidden={!visible}
                aria-current={isSelected(row) ? "true" : undefined}
              >
                <td data-label={say("Instrument", "เครื่องดนตรี")}>
                  {t(`booking.${row.instrument}`)}
                </td>
                <td data-label={say("Service", "บริการ")}>
                  <strong>{serviceName(row)}</strong>
                </td>
                <td
                  class="repair-guide-num"
                  data-label={say("Reference price", "ราคาอ้างอิง")}
                >
                  {rowPrice(row)}
                </td>
                <td data-label={say("Customers", "ลูกค้า")}>
                  <button
                    type="button"
                    role="switch"
                    class="repair-guide-switch"
                    aria-checked={visible}
                    aria-label={say(`Show ${label} to customers`, `แสดง ${label} แก่ลูกค้า`)}
                    disabled={busy || Boolean(toggling)}
                    onclick={() => toggleVisible(row)}
                  >
                    <span class="repair-guide-track" aria-hidden="true"
                      ><span class="repair-guide-thumb"></span></span
                    >
                    <span class="repair-guide-switch-text">
                      {toggling === rowKey(row)
                        ? say("Saving…", "กำลังบันทึก…")
                        : visible
                          ? say("Visible", "แสดงอยู่")
                          : say("Hidden", "ซ่อนอยู่")}
                    </span>
                  </button>
                </td>
                <td class="repair-guide-row-actions">
                  <button
                    type="button"
                    class="repair-guide-secondary"
                    aria-label={say(`Edit ${label}`, `แก้ไข ${label}`)}
                    onclick={() => editRow(row)}
                  >
                    {say("Edit", "แก้ไข")}
                  </button>
                  <button
                    type="button"
                    class="repair-guide-secondary"
                    aria-label={say(`Delete ${label}`, `ลบ ${label}`)}
                    disabled={busy || Boolean(toggling)}
                    onclick={() => deleteRow(row)}
                  >
                    {say("Delete", "ลบ")}
                  </button>
                </td>
              </tr>
            {:else}
              <tr>
                <td colspan="5" class="repair-guide-empty">
                  {say("No services match this filter.", "ไม่มีรายการที่ตรงกับตัวกรองนี้")}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
    <p
      class="repair-guide-list-status"
      class:repair-guide-error={listStatusKind === "error"}
      class:repair-guide-success={listStatusKind === "success"}
      role="status"
      aria-live="polite"
    >
      {listStatus}
    </p>
  </div>
  <div class="repair-guide-card" id="repair-guide-form">
    <h2 class="repair-guide-form-title">
      {say("Edit service", "แก้ไขรายการซ่อม")}
    </h2>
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
      <label class="repair-guide-visibility">
        <input type="checkbox" bind:checked={draft.popular} disabled={busy} />
        {say(
          "Show a Popular badge on this service",
          "แสดงป้าย Popular ที่บริการนี้",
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
            "Leave blank to quote the price after inspection.",
            "เว้นว่างไว้หากต้องการแจ้งราคาหลังตรวจ",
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
            <br />
            {say(
              "Start a line with - to show it as a ✓ item, like the built-in service cards.",
              "ขึ้นต้นบรรทัดด้วย - เพื่อแสดงเป็นรายการ ✓ แบบเดียวกับการ์ดบริการเดิม",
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
                "- Pad adjustment\n- Cork replacement",
                "- ปรับตั้งนวม\n- เปลี่ยนไม้ก๊อก",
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
            {#if parseRepairDetails(draft.details[locale]).some((block) => block.kind === "list")}
              <div
                class="repair-guide-preview"
                aria-label={say("Customer preview", "ตัวอย่างที่ลูกค้าเห็น")}
              >
                <span>{say("Customer preview", "ตัวอย่างที่ลูกค้าเห็น")}</span>
                {#each parseRepairDetails(draft.details[locale]) as block}
                  {#if block.kind === "list"}
                    <ul>
                      {#each block.items as item}
                        <li>
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
                          {item}
                        </li>
                      {/each}
                    </ul>
                  {:else}
                    <p>{block.text}</p>
                  {/if}
                {/each}
              </div>
            {/if}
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
        {status}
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
    font-size: 1rem;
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
    font-size: 1rem;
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
    font-size: 1rem;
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
    font-size: 1.0062rem;
    line-height: 1.5;
  }
  .repair-guide-language-heading > span {
    font-size: 1rem;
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
  .repair-guide-preview {
    margin-top: 0.25rem;
    padding: 0.75rem 0.9rem;
    border-radius: 0.65rem;
    background: var(--admin-bg, #f5f5f7);
    font-weight: 400;
    font-size: 1.0062rem;
  }
  .repair-guide-preview > span {
    display: block;
    font-size: 1rem;
    color: var(--admin-muted, #616169);
    margin-bottom: 0.4rem;
  }
  .repair-guide-preview ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.4rem;
  }
  .repair-guide-preview li {
    display: flex;
    align-items: flex-start;
    gap: 0.6rem;
  }
  .repair-guide-preview svg {
    width: 1.1rem;
    height: 1.1rem;
    flex: none;
    margin-top: 0.1rem;
    color: var(--admin-muted, #8a8a92);
  }
  .repair-guide-preview p {
    margin: 0.4rem 0;
    white-space: pre-line;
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
  .repair-guide-overview {
    margin-bottom: 1.5rem;
  }
  #repair-guide-form {
    scroll-margin-top: 1.5rem;
  }
  .repair-guide-form-title,
  .repair-guide-overview-head h2 {
    font-size: 1.25rem;
    margin: 0 0 1rem;
  }
  .repair-guide-overview-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    gap: 1rem;
    margin-bottom: 1rem;
  }
  .repair-guide-overview-head h2 {
    margin-bottom: 0.25rem;
  }
  .repair-guide-overview-head p {
    margin: 0;
    color: var(--admin-muted, #616169);
    font-size: 1.0062rem;
  }
  .repair-guide-editor .repair-guide-filter {
    flex-direction: row;
    align-items: center;
    gap: 0.6rem;
    font-weight: 500;
    white-space: nowrap;
  }
  .repair-guide-filter select {
    width: auto;
    min-width: 13rem;
    padding-block: 0.55rem;
  }
  .repair-guide-table-wrap {
    overflow-x: auto;
    border: 1px solid var(--admin-border, #dedee3);
    border-radius: 0.75rem;
  }
  .repair-guide-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 1.0637rem;
  }
  .repair-guide-table th {
    text-align: left;
    font-size: 1rem;
    font-weight: 600;
    color: var(--admin-muted, #616169);
    background: var(--admin-bg, #f5f5f7);
    padding: 0.65rem 1rem;
    position: sticky;
    top: 0;
    z-index: 1;
  }
  .repair-guide-table td {
    padding: 0.55rem 1rem;
    border-top: 1px solid var(--admin-border, #dedee3);
    vertical-align: middle;
  }
  .repair-guide-table td strong {
    font-weight: 600;
  }
  .repair-guide-table .repair-guide-num {
    text-align: right;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .repair-guide-table tbody tr:hover {
    background: #f9f9fb;
  }
  .repair-guide-table tr.is-selected {
    background: #eef5ff;
    box-shadow: inset 3px 0 0 var(--admin-accent, #0066cc);
  }
  .repair-guide-table tr.is-hidden td:not(:nth-child(4)):not(:last-child) {
    color: var(--admin-muted, #8a8a92);
  }
  .repair-guide-row-actions {
    text-align: right;
    width: 1%;
  }
  .repair-guide-row-actions .repair-guide-secondary {
    min-height: 36px;
    padding: 6px 14px;
  }
  .repair-guide-empty {
    text-align: center;
    color: var(--admin-muted, #616169);
    padding: 1.5rem;
  }
  .repair-guide-switch {
    display: inline-flex;
    align-items: center;
    gap: 0.6rem;
    min-height: 40px;
    background: none;
    border: 0;
    padding: 0;
    color: inherit;
    font: inherit;
    cursor: pointer;
    white-space: nowrap;
  }
  .repair-guide-switch:disabled {
    cursor: wait;
    opacity: 0.6;
  }
  .repair-guide-track {
    position: relative;
    width: 42px;
    height: 26px;
    border-radius: 999px;
    background: #d1d1d6;
    transition: background 0.2s;
    flex: none;
  }
  .repair-guide-thumb {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: #fff;
    box-shadow: 0 1px 3px #0000004d;
    transition: transform 0.2s;
  }
  .repair-guide-switch[aria-checked="true"] .repair-guide-track {
    background: #34c759;
  }
  .repair-guide-switch[aria-checked="true"] .repair-guide-thumb {
    transform: translateX(16px);
  }
  .repair-guide-switch-text {
    font-size: 1.0062rem;
    min-width: 4.5rem;
  }
  .repair-guide-list-status {
    margin: 0.75rem 0 0;
    min-height: 1.4rem;
    font-size: 1.0062rem;
    color: var(--admin-muted, #616169);
  }
  .repair-guide-list-status.repair-guide-error {
    color: var(--admin-danger, #a32727);
  }
  .repair-guide-list-status.repair-guide-success {
    color: #18794e;
  }
  @media (min-width: 641px) and (max-width: 1100px) {
    .repair-guide-table th,
    .repair-guide-table td {
      padding-inline: 0.6rem;
    }
    .repair-guide-table td:nth-child(-n + 2) {
      white-space: nowrap;
    }
    .repair-guide-switch-text {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .repair-guide-track,
    .repair-guide-thumb {
      transition: none;
    }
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
    .repair-guide-overview-head {
      flex-direction: column;
      align-items: stretch;
    }
    .repair-guide-editor .repair-guide-filter {
      flex-direction: column;
      align-items: stretch;
    }
    .repair-guide-filter select {
      width: 100%;
      min-width: 0;
    }
    .repair-guide-table-wrap {
      border: 0;
      overflow: visible;
    }
    .repair-guide-table thead {
      display: none;
    }
    .repair-guide-table,
    .repair-guide-table tbody,
    .repair-guide-table tr,
    .repair-guide-table td {
      display: block;
      width: 100%;
    }
    .repair-guide-table tr {
      border: 1px solid var(--admin-border, #dedee3);
      border-radius: 0.75rem;
      padding: 0.5rem 0.9rem;
      margin-bottom: 0.75rem;
    }
    .repair-guide-table td {
      border: 0;
      padding: 0.3rem 0;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 1rem;
    }
    .repair-guide-table td[data-label]::before {
      content: attr(data-label);
      font-size: 1rem;
      color: var(--admin-muted, #616169);
    }
    .repair-guide-table .repair-guide-num {
      text-align: right;
    }
    .repair-guide-row-actions {
      width: 100%;
    }
    .repair-guide-row-actions .repair-guide-secondary {
      width: 100%;
    }
  }
</style>
