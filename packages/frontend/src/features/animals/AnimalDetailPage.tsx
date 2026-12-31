import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { parseFeedingSessionsResponse } from "@vivarqo/contracts/care";
import type { FeedingEntryDto, FeedingSessionDto, FeedingSessionsResponseDto } from "@vivarqo/contracts/care";
import { api, ApiError } from "../../lib/api";
import { qrMatrix } from "../../lib/qr";
import { QrTemplateDialog } from "./QrTemplateDialog";
import { dateForInput, dateTimeInputToUtc, dateTimeInputValue, formatDate, formatDateTime, formatWeight, getArray, getString, gramsToWeight, queryString, todayDate, weightToGrams, weightUnitLabel } from "../../lib/domain";
import type { Locale } from "../../lib/domain";
import type { AnimalDto, AnimalNoteDto, AnimalDocumentDto, CareRecordDto, GeneticTraitDto, PublicShareDto, ShedDto, WeightDto } from "@vivarqo/contracts/animals";

import { translate } from "../../lib/i18n";
import { suggestedInventoryQuantity } from "../../lib/prey-inventory";
import { useResource } from "../../hooks/useResource";
import { AnimalMovementHistory } from "./AnimalMovementHistory";
import { AnimalHistoryTimeline } from "./AnimalHistoryTimeline";
import { AnimalFeedingInsights } from "./AnimalFeedingInsights";
import { AnimalDossierDialog } from "./AnimalDossierDialog";
import { AnimalOperationsPanel } from "./AnimalOperationsPanel";
import { WeightGrowthPanel } from "./WeightGrowthPanel";
import { AnimalHealthPanel } from "./AnimalHealthPanel";
import { ReptileCarePanel } from "./ReptileCarePanel";
import { getLocationPath } from "./location-tree";
import { calculateAnimalCompleteness } from "../../lib/animal-completeness";
import { RemoteSelect } from "../../components/RemoteSelect";
import { Alert, Badge, Button, DataTable, EmptyState, ErrorState, Field, Icon, IconButton, Input, LoadingState, Modal, Pagination, Panel, PanelHeader, Select, Textarea, useToast } from "../../components/ui";
import { requestConfirmation } from "../../components/GlobalDialogHost";

const sourceAnimalDetailEndpoint = (sourceId: string) => "/animals/" + encodeURIComponent(sourceId);

function calculateAnimalAge(birthDate: string | null | undefined, locale: Locale): string {
  if (!birthDate) return "—";
  const birth = new Date(birthDate);
  const now = new Date();
  if (Number.isNaN(birth.getTime()) || birth > now) return "—";
  let years = now.getFullYear() - birth.getFullYear();
  let months = now.getMonth() - birth.getMonth();
  if (now.getDate() < birth.getDate()) months -= 1;
  if (months < 0) { years -= 1; months += 12; }
  if (years === 0 && months === 0) return locale === "it" ? "Meno di un mese" : "Under one month";
  const yearLabel = locale === "it" ? (years === 1 ? "anno" : "anni") : (years === 1 ? "year" : "years");
  const monthLabel = locale === "it" ? (months === 1 ? "mese" : "mesi") : (months === 1 ? "month" : "months");
  return [years > 0 ? `${years} ${yearLabel}` : "", months > 0 ? `${months} ${monthLabel}` : ""].filter(Boolean).join(locale === "it" ? " e " : " and ");
}

export function AnimalDetailPage({ id, locale, navigate }: { id: string; locale: Locale; navigate: (path: string) => void }) {
  const t = (key: string) => translate(locale, key);
  const animalResource = useResource<{ animal: AnimalDto }>(`/animals/${encodeURIComponent(id)}`);
  const [tab, setTab] = useState("overview");
  const [internalQrBusy, setInternalQrBusy] = useState(false);
  const [qrCheckoutReturn, setQrCheckoutReturn] = useState<{
    status: "success" | "cancelled";
    sessionId: string | null;
    kind: "internal" | "public";
  } | null>(null);
  const [qrTemplateRequest, setQrTemplateRequest] = useState<{
    value: string; filename: string; visibleFields?: string[]; publicDescription?: string | null;
    publicPhotoAvailable?: boolean;
    kind: "internal" | "public";
    checkoutSessionId?: string | null; checkoutReturnStatus?: "success" | "cancelled" | null;
  } | null>(null);
  const processedCheckoutReturnForIdRef = useRef<string | null>(null);
  const [dossierOpen, setDossierOpen] = useState(false);
  const [recordKind, setRecordKind] = useState<"weight" | "shed" | "note" | null>(null);
  const [recordEdit, setRecordEdit] = useState<CareRecordDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [traitModal, setTraitModal] = useState(false);
  const [traitEdit, setTraitEdit] = useState<GeneticTraitDto | null>(null);
  const [traitBusy, setTraitBusy] = useState(false);
  const [traitError, setTraitError] = useState("");
  const [hatchlingCareModal, setHatchlingCareModal] = useState(false);
  const [hatchlingCareBusy, setHatchlingCareBusy] = useState(false);
  const [hatchlingCareForm, setHatchlingCareForm] = useState({ firstFeedingAt: "", firstFeedingAccepted: "", firstShedAt: "", readyForRehomingAt: "", availabilityStatus: "not_available", healthStatus: "unknown", healthNotes: "", notes: "" });
  const [traitForm, setTraitForm] = useState({
    traitName: "", traitValue: "", sourceAnimalId: "", confidenceNote: "", inheritanceMode: "", genotype: "", phenotypeRules: "", certainty: "unverified",
  });
  const [recordForm, setRecordForm] = useState({ date: "", weight: "", outcome: "complete", category: "general", title: "", body: "", notes: "" });
  const [feedingPage, setFeedingPage] = useState(1);
  const [feedingEditEntry, setFeedingEditEntry] = useState<FeedingEntryDto | null>(null);
  const [feedingBusy, setFeedingBusy] = useState(false);
  const [feedingFormError, setFeedingFormError] = useState("");
  const [feedingEditForm, setFeedingEditForm] = useState({
    performedAt: "", outcome: "ate", foodType: "", foodSize: "", foodWeightG: "", preyState: "unknown", inventoryItemId: "", inventoryQuantity: "", notes: "",
  });
  const { toast, show } = useToast();
  const showToastRef = useRef(show);
  showToastRef.current = show;
  const animal = animalResource.data?.animal;
  const summaryWeights = useResource<{ weights: WeightDto[]; pagination?: { total: number } }>(animal ? `/animals/${id}/weights?page=1&pageSize=1` : null);
  const summaryFeedings = useResource<FeedingSessionsResponseDto>(animal ? "/feeding-sessions" + queryString({ animalId: id, page: 1, pageSize: 1 }) : null, parseFeedingSessionsResponse);
  const summarySheds = useResource<{ sheds: ShedDto[]; pagination?: { total: number } }>(animal?.category === "reptiles" ? `/animals/${id}/sheds?page=1&pageSize=1` : null);
  const healthCheckSummary = useResource<{ records: Array<{ id: string; title: string; status: "ongoing" | "resolved" | "chronic"; nextDueAt: string | null }> }>(animal ? `/animals/${id}/health-records` : null);
  const weights = useResource<{ weights: WeightDto[] }>(animal && (tab === "feeding" || tab === "timeline") ? `/animals/${id}/weights?page=1&pageSize=100` : null);
  const sheds = useResource<{ sheds: ShedDto[] }>(animal?.category === "reptiles" && (tab === "health" || tab === "timeline") ? `/animals/${id}/sheds?page=1&pageSize=100` : null);
  const notes = useResource<{ notes: AnimalNoteDto[] }>(animal && tab === "timeline" ? `/animals/${id}/notes?page=1&pageSize=100` : null);
  const feedings = useResource<FeedingSessionsResponseDto>(animal && (tab === "feeding" || tab === "timeline") ? "/feeding-sessions" + queryString({ animalId: id, page: feedingPage, pageSize: 10 }) : null, parseFeedingSessionsResponse);
  const preyInventory = useResource<{ items: Array<{ id: string; name: string; unit: string; quantityOnHand: string | number }> }>(
    animal?.category === "reptiles" && feedingEditEntry ? "/inventory/items?page=1&pageSize=100&category=food" : null
  );
  const documents = useResource<{ documents: AnimalDocumentDto[] }>(animal && tab === "timeline" ? `/documents?animalId=${encodeURIComponent(id)}&page=1&pageSize=100` : null);
  const traits = useResource<{ traits: GeneticTraitDto[] }>(animal?.category === "reptiles" && tab === "reproduction" ? `/animals/${id}/genetic-traits?page=1&pageSize=100` : null);
  const hatchlingCare = useResource<{ care: { firstFeedingAt: string | null; firstFeedingAccepted: boolean | null; firstShedAt: string | null; readyForRehomingAt: string | null; availabilityStatus: "not_available" | "available" | "reserved" | "transferred"; healthStatus: "unknown" | "healthy" | "monitoring" | "treatment"; healthNotes: string | null; notes: string | null } | null; feedingCount: number; acceptedFeedings: number; weights: WeightDto[]; sheds: ShedDto[] }>(animal?.originOffspringBatchId ? `/animals/${id}/hatchling-care` : null);
  const share = useResource<{ share: PublicShareDto }>(animal && tab === "share" ? `/animals/${id}/public-share` : null);
  const birdProfile = useResource<{ profile: {
    ringType: string; ringNumber: string | null; ringYear: number | null;
    citesNumber: string | null; citesAnnex: string | null; citesAuthority: string | null;
    citesIssuedAt: string | null; citesExpiresAt: string | null;
  } | null }>(animal?.category === "birds" && tab === "overview" ? `/birds/${encodeURIComponent(id)}/profile` : null);

  useEffect(() => {
    // React Strict Mode replays mount effects in development. Process a Stripe
    // return once per animal so the generic tab reset cannot overwrite the
    // public-share tab after the URL has already been cleaned up.
    if (processedCheckoutReturnForIdRef.current === id) return;
    processedCheckoutReturnForIdRef.current = id;

    setFeedingPage(1);
    setFeedingEditEntry(null);

    const currentUrl = new URL(window.location.href);
    const checkoutStatus = currentUrl.searchParams.get("qr_template_checkout");
    if (checkoutStatus !== "success" && checkoutStatus !== "cancelled") {
      setTab("overview");
      setQrCheckoutReturn(null);
      return;
    }

    const sessionId = currentUrl.searchParams.get("session_id");
    const kind = currentUrl.searchParams.get("qr_template_kind") === "public" ? "public" : "internal";
    currentUrl.searchParams.delete("qr_template_checkout");
    currentUrl.searchParams.delete("session_id");
    currentUrl.searchParams.delete("qr_template_kind");
    window.history.replaceState(
      window.history.state,
      "",
      currentUrl.pathname + currentUrl.search + currentUrl.hash,
    );
    setTab(kind === "public" ? "share" : "overview");
    setQrCheckoutReturn({
      status: checkoutStatus,
      sessionId: checkoutStatus === "success" ? sessionId : null,
      kind,
    });
  }, [id]);

  useEffect(() => {
    if (!qrCheckoutReturn || !animal) return;
    const checkoutReturn = qrCheckoutReturn;

    if (checkoutReturn.kind === "public") {
      // The public share resource is fetched after the tab is restored. Reuse
      // its current URL and allowlist instead of switching to the internal QR.
      if (tab !== "share" || share.loading || (!share.data && !share.error)) return;
      const publicShare = share.data?.share;
      if (share.error || !publicShare?.isEnabled || !publicShare.url) {
        showToastRef.current(
          share.error?.message ??
          (locale === "it"
            ? "La scheda pubblica non è più disponibile. Riapri il QR dalla sezione Condivisione."
            : "The public profile is no longer available. Reopen its QR from the Sharing section."),
          "warning",
        );
        setQrCheckoutReturn(null);
        return;
      }
      setQrTemplateRequest({
        value: publicShare.url,
        filename: "vivarqo-public-" + id + ".svg",
        visibleFields: publicShare.visibleFields,
        publicDescription: publicShare.publicDescription,
        publicPhotoAvailable: Boolean(getString(animal, "photoUrl")),
        kind: "public",
        checkoutSessionId: checkoutReturn.sessionId,
        checkoutReturnStatus: checkoutReturn.status,
      });
      setQrCheckoutReturn(null);
      return;
    }

    let active = true;
    setInternalQrBusy(true);
    api.get<{ path: string }>(`/animals/${encodeURIComponent(id)}/internal-qr`)
      .then((result) => {
        if (!active) return;
        setQrTemplateRequest({
          value: window.location.origin + result.path,
          filename: "vivarqo-internal-" + id + ".svg",
          kind: "internal",
          checkoutSessionId: checkoutReturn.sessionId,
          checkoutReturnStatus: checkoutReturn.status,
        });
        setQrCheckoutReturn(null);
      })
      .catch((reason) => {
        if (!active) return;
        showToastRef.current(reason instanceof ApiError ? reason.message : (locale === "it" ? "Impossibile riaprire il selettore QR dopo il pagamento." : "Could not reopen the QR selector after payment."));
        setQrCheckoutReturn(null);
      })
      .finally(() => { if (active) setInternalQrBusy(false); });
    return () => { active = false; };
  }, [
    qrCheckoutReturn, animal?.id, id, locale, tab,
    share.loading, share.error, share.data?.share?.id, share.data?.share?.url,
    JSON.stringify(share.data?.share?.visibleFields ?? []), share.data?.share?.isEnabled, share.data?.share?.publicDescription,
  ]);

  useEffect(() => {
    const totalPages = feedings.data?.pagination.totalPages;
    if (totalPages !== undefined && feedingPage > Math.max(1, totalPages)) {
      setFeedingPage(Math.max(1, totalPages));
    }
  }, [feedings.data?.pagination.totalPages, feedingPage]);

  function openAnimalEdit() {
    navigate(`/animals?edit=${encodeURIComponent(id)}`);
  }

  function openRecord(kind: "weight" | "shed" | "note", existing?: CareRecordDto) {
    if (kind === "shed" && animal?.category !== "reptiles") return;
    setRecordKind(kind); setRecordEdit(existing ?? null); setFormError("");
    setRecordForm({
      date: existing ? dateForInput(getString(existing, kind === "weight" ? "measuredAt" : "occurredAt")) : todayDate(),
      weight: existing
        ? String(animal?.category === "dogs_cats"
          ? Number(getString(existing, "weightG")) / 1000
          : gramsToWeight(getString(existing, "weightG")))
        : "",
      outcome: existing ? getString(existing, "outcome", "complete") : "complete",
      category: existing ? getString(existing, "category", "general") : "general",
      title: existing ? getString(existing, "title") : "",
      body: existing ? getString(existing, "body") : "",
      notes: existing ? getString(existing, "notes") : ""
    });
  }

  async function saveRecord(event: FormEvent) {
    event.preventDefault(); setBusy(true); setFormError("");
    const isEdit = Boolean(recordEdit);
    const recordId = getString(recordEdit, "id");
    try {
      if (recordKind === "weight") {
        const weightG = animal?.category === "dogs_cats"
          ? Number(recordForm.weight) * 1000
          : weightToGrams(recordForm.weight);
        const payload = { measuredAt: dateTimeInputToUtc(recordForm.date + "T12:00"), weightG, notes: recordForm.notes || null };
        if (isEdit) await api.patch(`/weights/${recordId}`, payload); else await api.post(`/animals/${id}/weights`, payload);
      } else if (recordKind === "shed") {
        if (animal?.category !== "reptiles") throw new Error("Shed records are only available for reptiles");
        const payload = { occurredAt: dateTimeInputToUtc(recordForm.date + "T12:00"), outcome: recordForm.outcome, notes: recordForm.notes || null };
        if (isEdit) await api.patch(`/sheds/${recordId}`, payload); else await api.post(`/animals/${id}/sheds`, payload);
      } else if (recordKind === "note") {
        const payload = { occurredAt: dateTimeInputToUtc(recordForm.date + "T12:00"), title: recordForm.title || null, category: recordForm.category, body: recordForm.body };
        if (isEdit) await api.patch(`/animal-notes/${recordId}`, payload); else await api.post(`/animals/${id}/notes`, payload);
      }
      setRecordKind(null); weights.reload(); sheds.reload(); notes.reload(); animalResource.reload(); show(t("saveSuccess"));
    } catch (reason) { setFormError(reason instanceof ApiError ? reason.message : reason instanceof RangeError ? reason.message : t("operationFailed")); }
    finally { setBusy(false); }
  }

  async function deleteRecord(kind: "weight" | "shed" | "note", record: CareRecordDto) {
    const label = kind === "weight"
      ? (locale === "it" ? "pesata del " : "weight entry from ") + formatDate(getString(record, "measuredAt") || getString(record, "occurredAt"), locale)
      : kind === "shed"
        ? (locale === "it" ? "registrazione muta del " : "shed record from ") + formatDate(getString(record, "occurredAt"), locale)
        : getString(record, "title") || (locale === "it" ? "nota animale" : "animal note");
    const confirmed = await requestConfirmation({
      title: locale === "it" ? "Elimina registrazione animale" : "Delete animal record",
      description: locale === "it"
        ? <>Vuoi eliminare <strong>{label}</strong>? Lo storico dell'animale verrà aggiornato.</>
        : <>Delete <strong>{label}</strong>? The animal's history will be updated.</>,
      confirmLabel: t("delete"),
      cancelLabel: t("cancel")
    });
    if (!confirmed) return;
    const idValue = getString(record, "id");
    const path = kind === "weight" ? `/weights/${idValue}` : kind === "shed" ? `/sheds/${idValue}` : `/animal-notes/${idValue}`;
    try { await api.delete(path); weights.reload(); sheds.reload(); notes.reload(); show(t("delete")); }
    catch (reason) { show(reason instanceof ApiError ? reason.message : t("operationFailed")); }
  }

  function openFeedingEdit(session: FeedingSessionDto, entry: FeedingEntryDto) {
    setFeedingFormError("");
    setFeedingEditForm({
      performedAt: dateTimeInputValue(getString(session, "performedAt")),
      outcome: getString(entry, "outcome", "ate"),
      foodType: getString(entry, "foodType"),
      foodSize: getString(entry, "foodSize"),
      foodWeightG: getString(entry, "foodWeightG") ? String(gramsToWeight(getString(entry, "foodWeightG"))) : "",
      preyState: getString(entry, "preyState", "unknown"),
      inventoryItemId: getString(entry, "inventoryItemId"),
      inventoryQuantity: getString(entry, "inventoryQuantity"),
      notes: getString(entry, "notes"),
    });
    setFeedingEditEntry(entry);
  }

  async function saveFeedingEdit(event: FormEvent) {
    event.preventDefault();
    if (!feedingEditEntry) return;
    setFeedingBusy(true);
    setFeedingFormError("");
    try {
      await api.patch("/feeding-entries/" + getString(feedingEditEntry, "id"), {
        performedAt: dateTimeInputToUtc(feedingEditForm.performedAt),
        outcome: feedingEditForm.outcome,
        foodType: feedingEditForm.foodType || null,
        foodSize: feedingEditForm.foodSize || null,
        foodWeightG: feedingEditForm.foodWeightG ? weightToGrams(feedingEditForm.foodWeightG) : null,
        ...(animal?.category === "reptiles" ? {
          preyState: feedingEditForm.preyState,
          inventoryItemId: feedingEditForm.inventoryItemId || null,
          inventoryQuantity: feedingEditForm.inventoryItemId && feedingEditForm.inventoryQuantity ? Number(feedingEditForm.inventoryQuantity) : null,
        } : {}),
        notes: feedingEditForm.notes || null,
      });
      setFeedingEditEntry(null);
      feedings.reload();
      show(t("saveSuccess"));
    } catch (reason) {
      setFeedingFormError(reason instanceof ApiError ? reason.message : reason instanceof RangeError ? reason.message : t("operationFailed"));
    } finally {
      setFeedingBusy(false);
    }
  }

  async function deleteFeedingEntry(entry: FeedingEntryDto) {
    const confirmed = await requestConfirmation({
      title: locale === "it" ? "Elimina alimentazione" : "Delete feeding record",
      description: locale === "it"
        ? <>Vuoi eliminare questa registrazione alimentare di <strong>{animalName}</strong>?</>
        : <>Delete this feeding record for <strong>{animalName}</strong>?</>,
      confirmLabel: t("delete"),
      cancelLabel: t("cancel")
    });
    if (!confirmed) return;
    try {
      await api.delete("/feeding-entries/" + getString(entry, "id"));
      feedings.reload();
      show(t("delete"));
    } catch (reason) {
      show(reason instanceof ApiError ? reason.message : t("operationFailed"));
    }
  }

  function openGeneticTrait(existing?: GeneticTraitDto) {
    setTraitEdit(existing ?? null);
    setTraitError("");
    setTraitForm({
      traitName: existing?.traitName ?? "",
      traitValue: existing?.traitValue ?? "",
      sourceAnimalId: existing?.sourceAnimalId ?? "",
      confidenceNote: existing?.confidenceNote ?? "",
      inheritanceMode: existing?.inheritanceMode ?? "",
      genotype: existing?.genotype ?? "",
      phenotypeRules: existing?.phenotypeRules ? JSON.stringify(existing.phenotypeRules, null, 2) : "",
      certainty: existing?.certainty ?? "unverified",
    });
    setTraitModal(true);
  }

  async function saveGeneticTrait(event: FormEvent) {
    event.preventDefault();
    if (!traitForm.traitName.trim() || !traitForm.traitValue.trim()) {
      setTraitError(t("formRequired"));
      return;
    }
    if (traitForm.sourceAnimalId === id) {
      setTraitError(t("geneticSelfSourceError"));
      return;
    }
    if ((traitForm.inheritanceMode && !/^(?:[A-Za-z]{2}|[A-Za-z][A-Za-z0-9_-]{0,11}\|[A-Za-z][A-Za-z0-9_-]{0,11})$/.test(traitForm.genotype)) || (traitForm.genotype && !traitForm.inheritanceMode)) {
      setTraitError(locale === "it" ? "Per calcolare le probabilità servono sia la modalità di ereditarietà sia un genotipo di due alleli (es. Aa)." : "To calculate probabilities, provide both an inheritance mode and a two-allele genotype (e.g. Aa).");
      return;
    }
    let phenotypeRules: Record<string, string> | null = null;
    if (traitForm.phenotypeRules.trim()) {
      try {
        const parsed: unknown = JSON.parse(traitForm.phenotypeRules);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) ||
            Object.entries(parsed).some(([key, value]) => !key.trim() || typeof value !== "string" || !value.trim())) {
          throw new Error("invalid phenotype rules");
        }
        phenotypeRules = parsed as Record<string, string>;
      } catch {
        setTraitError(locale === "it" ? "Le regole fenotipo devono essere un oggetto JSON con genotipo come chiave e fenotipo come valore testuale." : "Phenotype rules must be a JSON object mapping genotype keys to phenotype labels.");
        return;
      }
    }
    setTraitBusy(true);
    setTraitError("");
    const payload = {
      traitName: traitForm.traitName.trim(),
      traitValue: traitForm.traitValue.trim(),
      sourceAnimalId: traitForm.sourceAnimalId || null,
      confidenceNote: traitForm.confidenceNote.trim() || null,
      inheritanceMode: traitForm.inheritanceMode || null,
      genotype: traitForm.genotype || null,
      phenotypeRules,
      certainty: traitForm.certainty,
    };
    try {
      if (traitEdit) await api.patch("/genetic-traits/" + traitEdit.id, payload);
      else await api.post("/animals/" + id + "/genetic-traits", payload);
      setTraitModal(false);
      setTraitEdit(null);
      traits.reload();
      show(t("saveSuccess"));
    } catch (reason) {
      setTraitError(reason instanceof ApiError ? reason.message : t("operationFailed"));
    } finally {
      setTraitBusy(false);
    }
  }

  function openHatchlingCare() {
    const care = hatchlingCare.data?.care;
    setHatchlingCareForm({
      firstFeedingAt: care?.firstFeedingAt?.slice(0, 10) ?? "",
      firstFeedingAccepted: care?.firstFeedingAccepted == null ? "" : care.firstFeedingAccepted ? "yes" : "no",
      firstShedAt: care?.firstShedAt?.slice(0, 10) ?? "",
      readyForRehomingAt: care?.readyForRehomingAt?.slice(0, 10) ?? "",
      availabilityStatus: care?.availabilityStatus ?? "not_available",
      healthStatus: care?.healthStatus ?? "unknown",
      healthNotes: care?.healthNotes ?? "",
      notes: care?.notes ?? "",
    });
    setHatchlingCareModal(true);
  }
  async function saveHatchlingCare(event: FormEvent) {
    event.preventDefault();
    setHatchlingCareBusy(true);
    const toIso = (value: string) => value ? new Date(value + "T12:00:00").toISOString() : null;
    try {
      await api.patch(`/animals/${encodeURIComponent(id)}/hatchling-care`, {
        firstFeedingAt: toIso(hatchlingCareForm.firstFeedingAt),
        firstFeedingAccepted: hatchlingCareForm.firstFeedingAccepted === "" ? null : hatchlingCareForm.firstFeedingAccepted === "yes",
        ...(animal?.category === "reptiles" ? { firstShedAt: toIso(hatchlingCareForm.firstShedAt) } : {}),
        readyForRehomingAt: toIso(hatchlingCareForm.readyForRehomingAt),
        availabilityStatus: hatchlingCareForm.availabilityStatus,
        healthStatus: hatchlingCareForm.healthStatus,
        healthNotes: hatchlingCareForm.healthNotes || null,
        notes: hatchlingCareForm.notes || null,
      });
      setHatchlingCareModal(false);
      hatchlingCare.reload();
      show(t("saveSuccess"));
    } catch (reason) { show(reason instanceof ApiError ? reason.message : t("operationFailed")); }
    finally { setHatchlingCareBusy(false); }
  }

  async function deleteGeneticTrait(trait: GeneticTraitDto) {
    const confirmed = await requestConfirmation({
      title: locale === "it" ? "Elimina carattere genetico" : "Delete genetic trait",
      description: locale === "it"
        ? <>Vuoi rimuovere <strong>{trait.traitName}</strong> dalla scheda di <strong>{animalName}</strong>?</>
        : <>Remove <strong>{trait.traitName}</strong> from <strong>{animalName}</strong>'s profile?</>,
      confirmLabel: t("delete"),
      cancelLabel: t("cancel")
    });
    if (!confirmed) return;
    try {
      await api.delete("/genetic-traits/" + trait.id);
      traits.reload();
      show(t("delete"));
    } catch (reason) {
      show(reason instanceof ApiError ? reason.message : t("operationFailed"));
    }
  }

  if (animalResource.loading && !animal) return <LoadingState />;
  if (animalResource.error || !animal) return <ErrorState message={animalResource.error?.message ?? t("noRecords")} retry={animalResource.reload} />;
  const animalName = getString(animal, "name");
  const isArchived = getString(animal, "status") === "archived";
  const productivityData = animal as typeof animal & {
    speciesTemplate?: { id: string; name: string; species: string } | null;
    tags?: Array<{ id: string; tag?: { id: string; name: string; color: string } }>;
    customFieldValues?: Array<{ id: string; value: unknown; field?: { id: string; label: string; fieldType: string; unit?: string | null } }>;
  };
  const displayCustomFieldValue = (value: unknown): string => {
    if (value === null || value === undefined || value === "") return "—";
    if (typeof value === "boolean") return value ? (locale === "it" ? "Sì" : "Yes") : "No";
    if (Array.isArray(value)) return value.map(String).join(", ");
    if (typeof value === "object") return JSON.stringify(value);
    return String(value);
  };
  const latestWeight = summaryWeights.data?.weights?.[0];
  const latestFeedingSession = summaryFeedings.data?.sessions?.[0];
  const latestFeedingEntry = latestFeedingSession?.entries.find((entry) => getString(entry, "animalId") === id);
  const latestShed = summarySheds.data?.sheds?.[0];
  const nowMs = Date.now();
  const upcomingHealthChecks = (healthCheckSummary.data?.records ?? [])
    .filter((record) => {
      if (record.status === "resolved" || !record.nextDueAt) return false;
      const dueAt = new Date(record.nextDueAt).getTime();
      return Number.isFinite(dueAt) && dueAt <= nowMs + 30 * 86_400_000;
    })
    .sort((a, b) => new Date(a.nextDueAt!).getTime() - new Date(b.nextDueAt!).getTime())
    .slice(0, 3);
  const profile = (animal.domainProfile ?? {}) as Record<string, unknown>;
  const completeness = calculateAnimalCompleteness({
    ...animal,
    hasWeightMeasurement: Boolean(latestWeight || animal.hasWeightMeasurement),
    hasFeedingRecord: Boolean(latestFeedingEntry || animal.hasFeedingRecord),
  }, locale);
  const profileFields: Array<{ label: string; value: string }> = [];
  const profileLabels: Record<string, { it: string; en: string }> = {
    subspecies: { it: "Sottospecie", en: "Subspecies" },
    feedingType: { it: "Tipologia alimentare", en: "Diet type" },
    usualPreyType: { it: "Preda abituale", en: "Usual prey" },
    preySize: { it: "Dimensione della preda", en: "Prey size" },
    preyWeightG: { it: "Peso indicativo preda", en: "Approximate prey weight" },
    feedingIntervalDays: { it: "Intervallo alimentare", en: "Feeding interval" },
    seasonalNotes: { it: "Gestione stagionale", en: "Seasonal management" },
    reptileVeterinarian: { it: "Veterinario per animali esotici", en: "Exotic animal veterinarian" },
    reptileClinic: { it: "Clinica veterinaria", en: "Veterinary clinic" },
    reptileVetPhone: { it: "Telefono veterinario", en: "Veterinary phone" },
    reptileVetEmail: { it: "Email veterinario", en: "Veterinary email" },
    avianVeterinarian: { it: "Veterinario aviario", en: "Avian veterinarian" },
    avianClinic: { it: "Clinica veterinaria", en: "Veterinary clinic" },
    avianVetPhone: { it: "Telefono veterinario", en: "Veterinary phone" },
    avianVetEmail: { it: "Email veterinario", en: "Veterinary email" },
    knownHealthIssues: { it: "Problemi sanitari conosciuti", en: "Known health issues" },
    vaccinationNotes: { it: "Note sulle vaccinazioni", en: "Vaccination notes" },
    healthNotes: { it: "Note sanitarie", en: "Health notes" },
    compatibilityNotes: { it: "Note di compatibilità", en: "Compatibility notes" },
    behavioralNotes: { it: "Note comportamentali", en: "Behavioural notes" },
    size: { it: "Taglia", en: "Size" },
    socialization: { it: "Socializzazione", en: "Socialization" },
    trainingAndEducation: { it: "Educazione e addestramento", en: "Training and education" },
    behavioralNeeds: { it: "Esigenze comportamentali", en: "Behavioural needs" },
    habitualFood: { it: "Alimentazione abituale", en: "Usual diet" },
    otherAnimalCohabitation: { it: "Convivenza con altri animali", en: "Cohabitation with other animals" },
    litterHabits: { it: "Utilizzo della lettiera", en: "Litter habits" },
    feedingHabits: { it: "Abitudini alimentari", en: "Feeding habits" },
    enclosure: { it: "Alloggiamento / terrario", en: "Enclosure" },
    brumation: { it: "Brumazione", en: "Brumation" },
    feedingNotes: { it: "Note alimentazione", en: "Feeding notes" },
    commonName: { it: "Nome comune", en: "Common name" },
    waterType: { it: "Tipo d'acqua", en: "Water type" },
    temperament: { it: "Temperamento", en: "Temperament" },
    maxSizeCm: { it: "Dimensione adulta", en: "Adult size" },
    shoaling: { it: "Specie gregaria", en: "Shoaling species" },
    diet: { it: "Alimentazione", en: "Diet" },
    tameness: { it: "Abitudine al contatto", en: "Tameness" },
    flightStatus: { it: "Capacità di volo", en: "Flight status" },
    breed: { it: "Razza", en: "Breed" },
    animalType: { it: "Tipo animale", en: "Animal type" },
    indoorOutdoor: { it: "Accesso all'esterno", en: "Outdoor access" },
    activityLevel: { it: "Livello di attività", en: "Activity level" },
    veterinarianName: { it: "Veterinario", en: "Veterinarian" },
    veterinaryClinic: { it: "Clinica veterinaria", en: "Veterinary clinic" },
    veterinaryPhone: { it: "Telefono veterinario", en: "Veterinary phone" },
    veterinaryEmail: { it: "Email veterinario", en: "Veterinary email" },
    veterinaryAddress: { it: "Indirizzo veterinario", en: "Veterinary address" },
    allergies: { it: "Allergie", en: "Allergies" },
    chronicConditions: { it: "Patologie croniche", en: "Chronic conditions" },
    sterilized: { it: "Sterilizzato", en: "Neutered / spayed" },
    vaccinationStatus: { it: "Vaccinazioni", en: "Vaccination status" },
    coatColor: { it: "Colore mantello", en: "Coat colour" },
    weightKg: { it: "Peso", en: "Weight" },
    ringType: { it: "Tipo identificativo", en: "Identification type" },
    ringYear: { it: "Anno anello", en: "Ring year" },
    citesAnnex: { it: "Allegato CITES", en: "CITES annex" },
    citesAuthority: { it: "Autorità CITES", en: "CITES authority" },
    citesIssuedAt: { it: "Rilascio CITES", en: "CITES issue date" },
    citesExpiresAt: { it: "Scadenza CITES", en: "CITES expiry date" },
  };
  const profileEnums: Record<string, Record<string, string>> = {
    brumation: { not_applicable: locale === "it" ? "Non applicabile" : "Not applicable", planned: locale === "it" ? "Pianificata" : "Planned", in_progress: locale === "it" ? "In corso" : "In progress", completed: locale === "it" ? "Completata" : "Completed" },
    feedingType: { carnivore: locale === "it" ? "Carnivoro" : "Carnivore", herbivore: locale === "it" ? "Erbivoro" : "Herbivore", omnivore: locale === "it" ? "Onnivoro" : "Omnivore", insectivore: locale === "it" ? "Insettivoro" : "Insectivore", piscivore: locale === "it" ? "Piscivoro" : "Piscivore", frugivore: locale === "it" ? "Frugivoro" : "Frugivore", other: locale === "it" ? "Altro" : "Other" },
    size: { toy: "Toy", small: locale === "it" ? "Piccola" : "Small", medium: locale === "it" ? "Media" : "Medium", large: locale === "it" ? "Grande" : "Large", giant: locale === "it" ? "Gigante" : "Giant" },
    waterType: { freshwater: locale === "it" ? "Acqua dolce" : "Freshwater", saltwater: locale === "it" ? "Marina" : "Saltwater", brackish: locale === "it" ? "Salmastra" : "Brackish" },
    tameness: { wild: locale === "it" ? "Selvatico" : "Wild", socialized: locale === "it" ? "Socializzato" : "Socialized", tame: locale === "it" ? "Addomesticato" : "Tame" },
    flightStatus: { full_flight: locale === "it" ? "Volo completo" : "Full flight", clipped: locale === "it" ? "Remiganti accorciate" : "Clipped", unknown: locale === "it" ? "Non noto" : "Unknown" },
    vaccinationStatus: { unknown: locale === "it" ? "Non noto" : "Unknown", not_up_to_date: locale === "it" ? "Da aggiornare" : "Not up to date", up_to_date: locale === "it" ? "In regola" : "Up to date" },
    animalType: { dog: locale === "it" ? "Cane" : "Dog", cat: locale === "it" ? "Gatto" : "Cat" },
    indoorOutdoor: { indoor: locale === "it" ? "Solo in casa" : "Indoor only", outdoor: locale === "it" ? "Solo esterno" : "Outdoor only", both: locale === "it" ? "Dentro e fuori" : "Indoor and outdoor" },
    activityLevel: { low: locale === "it" ? "Basso" : "Low", moderate: locale === "it" ? "Moderato" : "Moderate", high: locale === "it" ? "Alto" : "High" },
    ringType: { none: locale === "it" ? "Nessuno" : "None", unspecified: locale === "it" ? "Non specificato" : "Unspecified", closed: locale === "it" ? "Anello chiuso" : "Closed ring", open: locale === "it" ? "Anello aperto" : "Open ring", microchip: "Microchip" },
  };
  function addProfileField(key: string, value: unknown) {
    if (value === null || value === undefined || value === "") return;
    let formatted: string;
    if (typeof value === "boolean") formatted = value ? (locale === "it" ? "Sì" : "Yes") : (locale === "it" ? "No" : "No");
    else if (typeof value === "number") formatted = key === "weightKg" ? value + " kg" : key === "maxSizeCm" ? value + " cm" : key === "preyWeightG" ? value + " g" : key === "feedingIntervalDays" ? value + (locale === "it" ? " giorni" : " days") : String(value);
    else if (typeof value === "string") {
      formatted = profileEnums[key]?.[value] ?? value.replace(/_/g, " ");
      if ((key === "citesIssuedAt" || key === "citesExpiresAt") && value) formatted = formatDate(value, locale);
    } else return;
    profileFields.push({ label: profileLabels[key]?.[locale] ?? key, value: formatted });
  }
  const categoryProfileKeys: Record<string, string[]> = {
    reptiles: ["subspecies", "enclosure", "brumation", "feedingType", "usualPreyType", "preySize", "preyWeightG", "feedingNotes", "seasonalNotes", "reptileVeterinarian", "reptileClinic", "reptileVetPhone", "reptileVetEmail", "knownHealthIssues", "healthNotes"],
    fish: ["commonName", "waterType", "temperament", "maxSizeCm", "shoaling", "diet", "compatibilityNotes"],
    birds: ["diet", "tameness", "flightStatus", "behavioralNotes", "avianVeterinarian", "avianClinic", "avianVetPhone", "avianVetEmail", "knownHealthIssues", "vaccinationNotes", "healthNotes"],
    dogs_cats: ["animalType", "breed", "coatColor", "weightKg", "vaccinationStatus", "sterilized", "indoorOutdoor", "activityLevel", "size", "socialization", "trainingAndEducation", "behavioralNeeds", "habitualFood", "otherAnimalCohabitation", "litterHabits", "feedingHabits", "veterinarianName", "veterinaryClinic", "veterinaryPhone", "veterinaryEmail", "veterinaryAddress", "allergies", "chronicConditions"],
  };
  for (const key of categoryProfileKeys[animal.category] ?? []) {
    const value = key === "animalType" && profile.animalType == null
      ? (/felis|gatt|\bcat\b/i.test(getString(animal, "species")) ? "cat" : "dog")
      : profile[key];
    addProfileField(key, value);
  }
  if (animal.category === "birds" && birdProfile.data?.profile) {
    const bird = birdProfile.data.profile;
    for (const key of ["ringType", "ringYear", "citesAnnex", "citesAuthority", "citesIssuedAt", "citesExpiresAt"]) {
      addProfileField(key, bird[key as keyof typeof bird]);
    }
  }
  if (animal.category === "reptiles") addProfileField("feedingIntervalDays", animal.feedingIntervalDays);
  const tabItems = [
    ["overview", t("overview")],
    ["health", locale === "it" ? "Salute e cura" : "Health & care"],
    ["feeding", locale === "it" ? "Alimentazione e crescita" : "Feeding & growth"],
    ["reproduction", locale === "it" ? "Riproduzione e genetica" : "Reproduction & genetics"],
    ["timeline", locale === "it" ? "Documenti e cronologia" : "Documents & timeline"],
  ];

  async function downloadInternalQr() {
    setInternalQrBusy(true);
    try {
      const result = await api.get<{ path: string }>(`/animals/${encodeURIComponent(id)}/internal-qr`);
      setQrTemplateRequest({ value: window.location.origin + result.path, filename: "vivarqo-internal-" + id + ".svg", kind: "internal" });
      show(locale === "it" ? "Scegli un modello per il QR da stampare." : "Choose a print template for this QR code.");
    } catch (reason) {
      show(reason instanceof ApiError ? reason.message : t("operationFailed"));
    } finally {
      setInternalQrBusy(false);
    }
  }

  async function restoreAnimal() {
    const confirmed = await requestConfirmation({
      title: locale === "it" ? "Ripristina animale" : "Restore animal",
      description: locale === "it"
        ? <>Vuoi ripristinare la scheda di <strong>{animalName}</strong>? Tornerà nell'elenco degli animali attivi.</>
        : <>Restore <strong>{animalName}</strong>? It will return to the active animal list.</>,
      confirmLabel: t("restore"),
      cancelLabel: t("cancel"),
      danger: false
    });
    if (!confirmed) return;
    try {
      await api.post(`/animals/${encodeURIComponent(id)}/restore`);
      animalResource.reload();
      show(t("animalRestored"));
    } catch (reason) {
      show(reason instanceof ApiError ? reason.message : t("operationFailed"));
    }
  }

  return <div className="page-stack animal-detail-page">
    <div className="back-row"><button className="text-link" onClick={() => navigate("/animals")}>← {t("navAnimals")}</button></div>
    <section className="animal-hero">
      <div className="animal-hero-identity">
        <div className="animal-profile-avatar">{getString(animal, "photoUrl") ? <img src={getString(animal, "photoUrl")} alt="" /> : <Icon name="snake" size={30} />}</div>
        <div className="animal-profile-main">
          <div className="animal-hero-title"><h1>{animalName}</h1><Badge tone={getString(animal, "status") === "active" ? "success" : "neutral"}>{t(`animalStatus_${getString(animal, "status")}`)}</Badge></div>
          <p className="animal-hero-meta">{getString(animal, "species") || "—"} <span>·</span> {getString(animal, "sex") ? t(getString(animal, "sex")) : t("unknown")} <span>·</span> {locale === "it" ? "Codice" : "Code"}: {getString(animal, "identifier") || t("identifierMissing")}</p>
          <div className="animal-hero-classification">
            <Badge tone="neutral">{animal.category === "reptiles" ? (locale === "it" ? "Rettili" : "Reptiles") : animal.category === "fish" ? (locale === "it" ? "Pesci" : "Fish") : animal.category === "birds" ? (locale === "it" ? "Uccelli" : "Birds") : (locale === "it" ? "Cani e gatti" : "Dogs and cats")}</Badge>
            {animal.category === "reptiles" && getString(animal, "morph") && <span className="animal-hero-morph">{getString(animal, "morph")}</span>}
          </div>
        </div>
      </div>
      <div className="animal-hero-actions">
        <Button onClick={openAnimalEdit}><Icon name="edit" size={16} />{locale === "it" ? "Modifica scheda" : "Edit profile"}</Button>
        <Button variant="secondary" onClick={() => void downloadInternalQr()} loading={internalQrBusy}>
          <Icon name="qr-code" size={16} />{locale === "it" ? "Personalizza QR" : "Customize QR"}
        </Button>
        <details className="animal-detail-more-actions">
          <summary aria-label={locale === "it" ? "Altre azioni sulla scheda" : "More profile actions"}><Icon name="more-horizontal" size={19} /><span>{locale === "it" ? "Altre azioni" : "More actions"}</span></summary>
          <div className="animal-detail-more-menu">
            <button type="button" onClick={(event) => { setDossierOpen(true); event.currentTarget.closest("details")?.removeAttribute("open"); }}><Icon name="file-text" size={16} />{locale === "it" ? "Esporta dossier PDF" : "Export PDF dossier"}</button>
            <button type="button" onClick={(event) => { window.print(); event.currentTarget.closest("details")?.removeAttribute("open"); }}><Icon name="download" size={16} />{locale === "it" ? "Stampa scheda" : "Print profile"}</button>
            <button type="button" disabled={internalQrBusy} onClick={(event) => { void downloadInternalQr(); event.currentTarget.closest("details")?.removeAttribute("open"); }}><Icon name="qr-code" size={16} />{locale === "it" ? "Personalizza e stampa QR interno" : "Customize and print internal QR"}</button>
            <button type="button" onClick={(event) => { setTab("share"); event.currentTarget.closest("details")?.removeAttribute("open"); }}><Icon name="share-2" size={16} />{locale === "it" ? "Gestisci condivisione" : "Manage sharing"}</button>
            {isArchived && <button type="button" onClick={(event) => { void restoreAnimal(); event.currentTarget.closest("details")?.removeAttribute("open"); }}><Icon name="restore" size={16} />{t("restoreAnimal")}</button>}
          </div>
        </details>
      </div>
    </section>

    <section className="animal-operational-context" aria-label={locale === "it" ? "Posizione e prossimi controlli" : "Location and upcoming checks"}>
      <article className="animal-current-location">
        <span className="animal-context-icon"><Icon name="map-pin" size={18} /></span>
        <div><span>{locale === "it" ? "Posizione attuale" : "Current location"}</span><strong>{getString(animal, "locationLabel") || (locale === "it" ? "Nessuna posizione assegnata" : "No location assigned")}</strong></div>
      </article>
      <article className="animal-upcoming-checks">
        <div className="animal-upcoming-checks-heading"><span className="animal-context-icon"><Icon name="calendar-clock" size={18} /></span><div><span>{locale === "it" ? "Controlli sanitari" : "Health checks"}</span><button type="button" onClick={() => setTab("health")}>{locale === "it" ? "Apri salute e cura" : "Open health & care"}</button></div></div>
        {healthCheckSummary.loading && !healthCheckSummary.data ? <p className="muted-note">{t("loading")}</p>
          : healthCheckSummary.error ? <div className="animal-upcoming-empty"><span>{locale === "it" ? "Controlli non disponibili" : "Checks unavailable"}</span><button type="button" onClick={healthCheckSummary.reload}>{t("retry")}</button></div>
          : upcomingHealthChecks.length ? <ul>{upcomingHealthChecks.map((record) => {
              const dueAt=new Date(record.nextDueAt!);
              const overdue=dueAt.getTime()<new Date(new Date().toDateString()).getTime();
              return <li key={record.id} className={overdue?"is-overdue":""}><strong>{record.title}</strong><span>{overdue?(locale==="it"?"Scaduto":"Overdue"):(locale==="it"?"In scadenza":"Due soon")} · {formatDate(record.nextDueAt!,locale)}</span></li>;
            })}</ul>
          : <p className="animal-upcoming-empty">{locale === "it" ? "Nessun controllo sanitario imminente registrato." : "No upcoming health checks recorded."}</p>}
      </article>
    </section>

    <section className="animal-summary-grid" aria-label={locale === "it" ? "Ultime registrazioni" : "Latest records"}>
      <article className="animal-summary-card">
        <span>{t("lastWeight")}</span>
        {summaryWeights.loading && !summaryWeights.data ? <strong>…</strong> : summaryWeights.error ? <><strong className="animal-summary-empty">{t("summaryUnavailable")}</strong><button className="text-link" onClick={summaryWeights.reload}>{t("retry")}</button></> : latestWeight ? <><strong>{formatAnimalWeight(Number(latestWeight.weightG),locale,animal.category)}</strong><small>{formatDate(latestWeight.measuredAt,locale)} · {(summaryWeights.data?.pagination?.total??1)} {locale==="it"?"pesate registrate":"weigh-ins recorded"}</small></> : <strong className="animal-summary-empty">{locale==="it"?"Nessuna pesata registrata":"No weight recorded"}</strong>}
      </article>
      <article className="animal-summary-card">
        <span>{t("lastFeeding")}</span>
        {summaryFeedings.loading && !summaryFeedings.data ? <strong>…</strong> : summaryFeedings.error ? <><strong className="animal-summary-empty">{t("summaryUnavailable")}</strong><button className="text-link" onClick={summaryFeedings.reload}>{t("retry")}</button></> : latestFeedingSession && latestFeedingEntry ? <><strong>{formatDate(latestFeedingSession.performedAt,locale)}</strong><small>{t(getString(latestFeedingEntry,"outcome")==="unknown"?"feedingUnknown":getString(latestFeedingEntry,"outcome"))} · {(summaryFeedings.data?.pagination.total??1)} {locale==="it"?"registrazioni":"records"}</small></> : <strong className="animal-summary-empty">{locale==="it"?"Nessun pasto registrato":"No feeding recorded"}</strong>}
      </article>
      {animal.category==="reptiles" && <article className="animal-summary-card">
        <span>{locale==="it"?"Ultima muta":"Last shed"}</span>
        {summarySheds.loading && !summarySheds.data ? <strong>…</strong> : summarySheds.error ? <><strong className="animal-summary-empty">{t("summaryUnavailable")}</strong><button className="text-link" onClick={summarySheds.reload}>{t("retry")}</button></> : latestShed ? <><strong>{formatDate(latestShed.occurredAt,locale)}</strong><small>{latestShed.outcome==="complete"?(locale==="it"?"Completa":"Complete"):latestShed.outcome==="partial"?(locale==="it"?"Parziale":"Partial"):t("unknown")} · {(summarySheds.data?.pagination?.total??1)} {locale==="it"?"mute registrate":"sheds recorded"}</small></> : <strong className="animal-summary-empty">{locale==="it"?"Nessuna muta registrata":"No shed recorded"}</strong>}
      </article>}
    </section>

    <section className="animal-completeness-panel" aria-label={locale === "it" ? "Completezza del profilo" : "Profile completeness"}>
      <div className="animal-completeness-header">
        <div>
          <strong>{completeness.complete ? (locale === "it" ? "Profilo completo" : "Profile complete") : (locale === "it" ? "Da completare" : "To complete")}</strong>
          <small>{locale === "it" ? "La completezza è un aiuto: nessun dato facoltativo blocca la gestione." : "Completeness is guidance: missing optional data never blocks animal management."}</small>
        </div>
        <strong className="animal-completeness-score">{completeness.percentage}%</strong>
      </div>
      <div className="animal-completeness-track" role="progressbar"
        aria-label={locale === "it" ? "Completezza del profilo" : "Profile completeness"}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={completeness.percentage}>
        <span style={{ width: completeness.percentage + "%" }} />
      </div>
      <div className="animal-completeness-items">
        {completeness.items.map((item) => <div key={item.key} className={item.complete ? "is-complete" : "is-missing"}>
          <span aria-hidden="true">{item.complete ? "✓" : "○"}</span><span>{item.label}</span>
        </div>)}
      </div>
      <p className="animal-completeness-note">
        {animal.hasDocuments
          ? (locale === "it" ? "Documenti: presenti." : "Documents: attached.")
          : (locale === "it" ? "Documenti: non inseriti. Potrai aggiungerli dalla sezione Documenti." : "Documents: none attached. You can add them from the Documents section.")}
      </p>
    </section>
    {isArchived && <Alert tone="warning">{t("archivedAnimalNotice")}</Alert>}
    {tab !== "share" && <nav className="animal-section-tabs" aria-label={locale === "it" ? "Sezioni della scheda animale" : "Animal profile sections"}>
      {tabItems.map(([key,label]) => <button key={key} type="button" aria-current={tab===key?"page":undefined} className={tab===key?"selected":""} onClick={() => setTab(key)}>{label}</button>)}
    </nav>}

    {tab === "overview" && <div className="page-stack animal-overview-stack">
      <AnimalOperationsPanel
        animalId={id}
        category={animal.category}
        statusLabel={t("animalStatus_" + getString(animal, "status"))}
        locale={locale}
        readOnly={isArchived}
        healthRecords={healthCheckSummary.data?.records ?? []}
        onNewFeeding={() => navigate("/feeding?animalId=" + encodeURIComponent(id) + "&create=1")}
        onBulkFeeding={() => navigate("/feeding?bulk=1&animalId=" + encodeURIComponent(id))}
        onNewWeight={() => openRecord("weight")}
        onNewShed={animal.category === "reptiles" ? () => openRecord("shed") : undefined}
        onNewNote={() => openRecord("note")}
        onNewTask={() => navigate("/tasks?animalId=" + encodeURIComponent(id) + "&create=1")}
        onOpenHealth={() => setTab("health")}
        onOpenReproduction={() => setTab("reproduction")}
      />
      <div className="detail-grid">
      {animal.populationOrigin?.population && <Panel>
        <PanelHeader title={locale === "it" ? "Provenienza dalla popolazione acquario" : "Aquarium population origin"} />
        <div className="detail-fields">
          <Detail label={locale === "it" ? "Specie del gruppo" : "Source group species"} value={animal.populationOrigin.population.commonName || animal.populationOrigin.population.scientificName || animal.populationOrigin.population.speciesKey} />
          <Detail label={locale === "it" ? "Chiave specie" : "Species key"} value={animal.populationOrigin.population.speciesKey} />
          <Detail label={locale === "it" ? "Acquario di origine" : "Source aquarium"} value={animal.populationOrigin.population.aquarium?.name || animal.populationOrigin.population.aquariumId} />
          <Detail label={locale === "it" ? "Data conversione" : "Conversion date"} value={formatDate(animal.populationOrigin.convertedAt, locale)} />
        </div>
      </Panel>}

            <Panel><PanelHeader title={t("overview")} /><div className="detail-fields">
        {getString(animal, "identifier") && <Detail label={t("identifier")} value={getString(animal, "identifier")} />}
        <Detail label={t("species")} value={getString(animal, "species")} />
        <Detail label={t("sex")} value={animal.sex ? t(animal.sex) : (locale === "it" ? "Non specificato" : "Unspecified")} />
        {animal.category === "reptiles" && getString(animal, "morph") && <Detail label={t("morph")} value={getString(animal, "morph")} />}
        {animal.birthDate && <>
          <Detail label={locale === "it" ? "Data di nascita" : "Birth date"} value={formatDate(animal.birthDate, locale) + (animal.birthDateEstimated ? (locale === "it" ? " · stimata" : " · estimated") : "")} />
          <Detail label={locale === "it" ? "Età attuale" : "Current age"} value={calculateAnimalAge(animal.birthDate, locale) + (animal.birthDateEstimated ? (locale === "it" ? " (stimata)" : " (estimated)") : "")} />
        </>}
        {animal.acquiredDate && <Detail label={t("acquiredDate")} value={formatDate(animal.acquiredDate, locale)} />}
        {animal.collectionEntryDate && <Detail label={locale === "it" ? "Ingresso in collezione" : "Collection entry"} value={formatDate(animal.collectionEntryDate, locale)} />}
        {animal.originType && <Detail label={locale === "it" ? "Tipo di origine" : "Origin type"} value={animal.originType} />}
        {animal.originScope && <Detail label={locale === "it" ? "Origine interna o esterna" : "Internal or external origin"} value={animal.originScope === "internal" ? (locale === "it" ? "Interna" : "Internal") : (locale === "it" ? "Esterna" : "External")} />}
        {animal.originPlace && <Detail label={locale === "it" ? "Luogo di provenienza" : "Origin place"} value={animal.originPlace} />}
        {animal.previousBreeder && <Detail label={locale === "it" ? "Allevatore precedente" : "Previous breeder"} value={animal.previousBreeder} />}
        {animal.previousOwner && <Detail label={locale === "it" ? "Proprietario precedente" : "Previous owner"} value={animal.previousOwner} />}
        {animal.locationLabel && <Detail label={t("location")} value={animal.locationLabel} />}
        {(animal.identifiers ?? []).filter((item) => item.identifierType !== "internal_code" && item.value.trim()).map((item) => <Detail key={item.id} label={({ microchip: "Microchip", ring: locale === "it" ? "Anello" : "Ring", cites: "CITES", individual: locale === "it" ? "Identificazione individuale" : "Individual identification" } as Record<string, string>)[item.identifierType] ?? item.identifierType} value={item.value} />)}
      </div></Panel>
      {(productivityData.speciesTemplate || productivityData.tags?.length || productivityData.customFieldValues?.length) ? <Panel>
        <PanelHeader title={locale === "it" ? "Modello, etichette e campi personalizzati" : "Template, tags and custom fields"} />
        {productivityData.speciesTemplate && <p className="detail-copy">{locale === "it" ? "Modello applicato (i valori sono stati confermati e possono essere modificati): " : "Applied template (values have been confirmed and remain editable): "}<strong>{productivityData.speciesTemplate.name}</strong></p>}
        {productivityData.tags?.length ? <div className="inline-actions" aria-label={locale === "it" ? "Etichette" : "Tags"}>
          {productivityData.tags.map((assignment) => assignment.tag ? <span key={assignment.tag.id} style={{ border: "1px solid " + assignment.tag.color, color: assignment.tag.color, borderRadius: 999, padding: "3px 9px", fontSize: 12 }}>{assignment.tag.name}</span> : null)}
        </div> : null}
        {productivityData.customFieldValues?.length ? <div className="detail-fields">
          {productivityData.customFieldValues.filter((item) => item.field).map((item) => <Detail key={item.id} label={(item.field?.label ?? "") + (item.field?.unit ? " (" + item.field.unit + ")" : "")} value={displayCustomFieldValue(item.value)} />)}
        </div> : null}
      </Panel> : null}
      {profileFields.length > 0 && <Panel>
        <PanelHeader title={locale === "it" ? "Dati specifici della categoria" : "Category-specific details"} />
        <div className="detail-fields">{profileFields.map((field) => <Detail key={field.label} label={field.label} value={field.value} />)}</div>
      </Panel>}



      </div>
    </div>}

    {tab === "feeding" && <div className="page-stack">
      <AnimalFeedingInsights id={id} locale={locale} readOnly={isArchived} />
      <div className="detail-grid">
        <Panel>
          <PanelHeader title={t("feedingHistory")} action={!isArchived ? <Button size="sm" onClick={() => navigate("/feeding?animalId=" + encodeURIComponent(id) + "&create=1")}><Icon name="feed" size={14} />{t("newFeeding")}</Button> : undefined} />
          {feedings.loading && !feedings.data ? <LoadingState /> : feedings.error ? <ErrorState message={feedings.error.message} retry={feedings.reload} /> : feedings.data?.sessions.length ? <div className="session-list">
            {feedings.data.sessions.map((session) => {
              const entries = session.entries;
              const entry = entries.find((candidate) => getString(candidate, "animalId") === id);
              if (!entry) return null;
              const outcomeValue = getString(entry, "outcome");
              const foodWeight = getString(entry, "foodWeightG");
              return <article className="session-card" key={getString(entry, "id")}>
                <div className="session-date">
                  <span>{formatDateTime(getString(session, "performedAt"), locale)}</span>
                  <Badge tone={outcomeValue === "ate" ? "success" : outcomeValue === "refused" ? "warning" : "neutral"}>{t(outcomeValue === "unknown" ? "feedingUnknown" : outcomeValue)}</Badge>
                </div>
                <div className="feeding-entry">
                  <div className="feeding-detail">
                    <span>{getString(entry, "foodType") || "—"} · {getString(entry, "foodSize") || "—"}</span>
                    {foodWeight ? <small>{formatWeight(foodWeight, locale)}</small> : null}
                    {animal.category === "reptiles" && <>
                      <small>{({ unknown: locale === "it" ? "Stato preda non specificato" : "Prey condition unspecified", frozen: locale === "it" ? "Congelata" : "Frozen", thawed: locale === "it" ? "Scongelata" : "Thawed", live: locale === "it" ? "Viva" : "Live" } as Record<string, string>)[getString(entry, "preyState", "unknown")]}</small>
                      {getString(entry, "inventoryItemId") && <small>{Boolean(entry.inventoryDeducted) ? (locale === "it" ? "Scaricata dal magazzino" : "Deducted from inventory") : (locale === "it" ? "Collegata al magazzino · non scaricata" : "Linked to inventory · not deducted")}</small>}
                    </>}
                  </div>
                  {!isArchived && <div className="row-actions">
                    <IconButton label={t("edit")} onClick={() => openFeedingEdit(session, entry)}><Icon name="edit" size={15} /></IconButton>
                    <IconButton label={t("delete")} onClick={() => void deleteFeedingEntry(entry)}><Icon name="trash" size={15} /></IconButton>
                  </div>}
                </div>
                {getString(entry, "notes") && <p className="muted-note">{getString(entry, "notes")}</p>}
                {getString(session, "notes") && <p className="muted-note">{getString(session, "notes")}</p>}
              </article>;
            })}
          </div> : <EmptyState title={t("noFeedings")} description={t("emptyHint")} />}
          {feedings.data?.pagination && <Pagination page={feedings.data.pagination.page} totalPages={feedings.data.pagination.totalPages} onChange={setFeedingPage} label={t("page")} />}
        </Panel>
        <Panel><PanelHeader title={t("weightHistory")} action={!isArchived ? <Button size="sm" onClick={() => openRecord("weight")}><Icon name="plus" size={14} />{t("addWeight")}</Button> : undefined} />
          <WeightGrowthPanel animalId={id} category={animal.category} locale={locale} readOnly={isArchived} />
          <RecordList readOnly={isArchived} records={weights.data?.weights ?? []} kind="weight" category={animal.category} locale={locale} onEdit={(record) => openRecord("weight", record)} onDelete={(record) => void deleteRecord("weight", record)} />
        </Panel>


      </div>

    </div>}

    {tab === "health" && <div className="page-stack animal-health-section">
      <AnimalHealthPanel animalId={id} locale={locale} archived={isArchived} onDocuments={() => setTab("timeline")} />
      {animal.category === "reptiles" && <ReptileCarePanel animalId={id} locale={locale} archived={isArchived} />}
      {animal.category === "reptiles" && <Panel>
        <PanelHeader title={locale === "it" ? "Storico mute" : "Shed history"} action={!isArchived ? <Button size="sm" onClick={() => openRecord("shed")}><Icon name="plus" size={14} />{t("add")}</Button> : undefined} />
        {sheds.loading && !sheds.data ? <LoadingState /> : sheds.error ? <ErrorState message={sheds.error.message} retry={sheds.reload} /> :
          <RecordList readOnly={isArchived} records={sheds.data?.sheds ?? []} kind="shed" locale={locale} onEdit={(record) => openRecord("shed", record)} onDelete={(record) => void deleteRecord("shed", record)} />}
      </Panel>}
    </div>}

    {tab === "timeline" && <div className="page-stack animal-timeline-section">
      <Panel><PanelHeader title={t("documentsTab")} action={!isArchived ? <Button onClick={() => navigate(`/documents?animalId=${id}`)}><Icon name="upload" size={15} />{t("uploadDocument")}</Button> : undefined} />
      {documents.loading && !documents.data ? <LoadingState /> : documents.error ? <ErrorState message={documents.error.message} retry={documents.reload} /> :
        documents.data?.documents?.length ? <DataTable headers={[t("name"), t("documentCategory"), t("date"), locale === "it" ? "Scadenza" : "Expiry", t("actions")]} rows={documents.data.documents.map((doc) => [
        <strong>{getString(doc, "originalFilename")}</strong>, getString(doc, "category"), formatDate(getString(doc, "createdAt"), locale),
        getString(doc, "expiresAt") ? formatDate(getString(doc, "expiresAt"), locale) : "—",
        <div className="row-actions"><IconButton label={t("download")} onClick={() => void api.download(`/documents/${getString(doc, "id")}/download`, getString(doc, "originalFilename", "document"))}><Icon name="download" /></IconButton></div>
      ])} empty={t("noDocuments")} /> : <EmptyState title={t("noDocuments")} description={t("emptyHint")} />}</Panel>
      {(feedings.loading && !feedings.data) || (weights.loading && !weights.data) || (notes.loading && !notes.data) || (animal.category === "reptiles" && sheds.loading && !sheds.data)
        ? <Panel><LoadingState /></Panel>
        : <AnimalHistoryTimeline
            animal={{ id, name: animal.name, category: animal.category }}
            locale={locale}
            navigate={navigate}
            readOnly={isArchived}
            sessions={feedings.data?.sessions ?? []}
            weights={weights.data?.weights ?? []}
            sheds={sheds.data?.sheds ?? []}
            notes={notes.data?.notes ?? []}
            feedingPagination={feedings.data?.pagination ? { page: feedings.data.pagination.page, totalPages: feedings.data.pagination.totalPages } : undefined}
            onFeedingPageChange={setFeedingPage}
            onEditFeeding={openFeedingEdit}
            onDeleteFeeding={(entry) => void deleteFeedingEntry(entry)}
            onEditCare={(kind, record) => openRecord(kind, record)}
            onDeleteCare={(kind, record) => void deleteRecord(kind, record)}
            onNewFeeding={() => navigate("/feeding?animalId=" + encodeURIComponent(id) + "&create=1")}
            onNewWeight={() => openRecord("weight")}
            onNewShed={() => openRecord("shed")}
            onNewNote={() => openRecord("note")}
          />}
      <div className="detail-grid">
        <Panel><PanelHeader title={t("animalNotes")} action={!isArchived ? <Button size="sm" onClick={() => openRecord("note")}><Icon name="plus" size={14} />{t("add")}</Button> : undefined} />
          <RecordList readOnly={isArchived} records={notes.data?.notes ?? []} kind="note" locale={locale} onEdit={(record) => openRecord("note", record)} onDelete={(record) => void deleteRecord("note", record)} />
        </Panel>
<Panel><PanelHeader title={locale === "it" ? "Note anagrafiche" : "Profile notes"} /><p className="detail-copy">{getString(animal, "notes") || (locale === "it" ? "Nessuna nota anagrafica registrata." : "No profile notes recorded.")}</p></Panel>
      </div>
      <AnimalMovementHistory id={id} locale={locale} readOnly={isArchived} onTransferRecorded={animalResource.reload} />
    </div>}

    {tab === "reproduction" && <div className="page-stack animal-reproduction-section">
      <div className="detail-grid">
      {animal.originOffspringBatchId && <Panel>
        <PanelHeader title={locale === "it" ? "Crescita e prime cure" : "Hatchling care"} action={!isArchived ? <Button size="sm" variant="secondary" onClick={openHatchlingCare}>{locale === "it" ? "Aggiorna tappe" : "Update milestones"}</Button> : undefined} />
        {hatchlingCare.loading && !hatchlingCare.data ? <LoadingState />
          : hatchlingCare.error ? <ErrorState message={hatchlingCare.error.message} retry={hatchlingCare.reload} />
          : hatchlingCare.data ? <>
            <div className="detail-fields">
              <Detail label={locale === "it" ? "Prime alimentazioni" : "Feedings"} value={`${hatchlingCare.data.acceptedFeedings}/${hatchlingCare.data.feedingCount} ${locale === "it" ? "accettate" : "accepted"}`} />
              <Detail label={locale === "it" ? "Misurazioni peso" : "Weight records"} value={String(hatchlingCare.data.weights.length)} />
              {animal.category === "reptiles" && <Detail label={locale === "it" ? "Mute registrate" : "Sheds recorded"} value={String(hatchlingCare.data.sheds.length)} />}
              <Detail label={locale === "it" ? "Disponibilità cessione" : "Rehoming status"} value={hatchlingCare.data.care
                ? (locale === "it" ? ({ not_available: "Non disponibile", available: "Disponibile", reserved: "Riservato", transferred: "Ceduto" }[hatchlingCare.data.care.availabilityStatus]) : ({ not_available: "Not available", available: "Available", reserved: "Reserved", transferred: "Transferred" }[hatchlingCare.data.care.availabilityStatus]))
                : (locale === "it" ? "Non registrata" : "Not recorded")} />
              <Detail label={locale === "it" ? "Prima alimentazione" : "First feeding"} value={hatchlingCare.data.care?.firstFeedingAt ? formatDate(hatchlingCare.data.care.firstFeedingAt, locale) : (locale === "it" ? "Non registrata" : "Not recorded")} />
              <Detail label={locale === "it" ? "Prima alimentazione accettata" : "First feeding accepted"} value={hatchlingCare.data.care?.firstFeedingAccepted == null ? (locale === "it" ? "Non registrato" : "Not recorded") : hatchlingCare.data.care.firstFeedingAccepted ? (locale === "it" ? "Sì" : "Yes") : (locale === "it" ? "No" : "No")} />
              {animal.category === "reptiles" && <Detail label={locale === "it" ? "Prima muta" : "First shed"} value={hatchlingCare.data.care?.firstShedAt ? formatDate(hatchlingCare.data.care.firstShedAt, locale) : (locale === "it" ? "Non registrata" : "Not recorded")} />}
              <Detail label={locale === "it" ? "Pronto per cessione dal" : "Ready for rehoming"} value={hatchlingCare.data.care?.readyForRehomingAt ? formatDate(hatchlingCare.data.care.readyForRehomingAt, locale) : (locale === "it" ? "Non registrata" : "Not recorded")} />
              <Detail label={locale === "it" ? "Stato di salute" : "Health status"} value={hatchlingCare.data.care?.healthStatus
                ? ({ unknown: locale === "it" ? "Non valutato" : "Unknown", healthy: locale === "it" ? "Regolare" : "Healthy", monitoring: locale === "it" ? "Da monitorare" : "Monitoring", treatment: locale === "it" ? "In trattamento" : "Under treatment" } as Record<string,string>)[hatchlingCare.data.care.healthStatus]
                : (locale === "it" ? "Non registrato" : "Not recorded")} />
            </div>
            {hatchlingCare.data.care?.healthNotes && <p className="detail-copy">{locale === "it" ? "Note sanitarie: " : "Health notes: "}{hatchlingCare.data.care.healthNotes}</p>}
            {hatchlingCare.data.care?.notes && <p className="detail-copy">{hatchlingCare.data.care.notes}</p>}
          </> : <EmptyState title={locale === "it" ? "Prime cure non registrate" : "No hatchling care recorded"} />}
        <p className="muted-note">{locale === "it" ? "Le alimentazioni, i pesi e le mute provengono dai normali registri di cura dell'animale." : "Feedings, weights and sheds are sourced from the animal's standard care records."}</p>
      </Panel>}
      {(animal.mother || animal.father || animal.motherAnimalId || animal.fatherAnimalId || getString(animal, "motherDescription") || getString(animal, "fatherDescription") || animal.originClutchId)
        ? <Panel>
          <PanelHeader title={locale === "it" ? "Genealogia" : "Genealogy"} description={locale === "it" ? "Apri i genitori per consultare anche le generazioni precedenti." : "Open either parent to inspect earlier generations."} />
          <div className="detail-fields">
            {(animal.mother || getString(animal, "motherDescription")) && <div className="detail-field"><span>{locale === "it" ? "Madre" : "Mother"}</span>{animal.mother ? <button className="text-link" onClick={() => navigate(`/animals/${encodeURIComponent(animal.mother!.id)}`)}>{animal.mother.name}{animal.category === "reptiles" && animal.mother.morph ? ` · ${animal.mother.morph}` : ""}</button> : <strong>{getString(animal, "motherDescription")}</strong>}</div>}
            {(animal.father || getString(animal, "fatherDescription")) && <div className="detail-field"><span>{locale === "it" ? "Padre" : "Father"}</span>{animal.father ? <button className="text-link" onClick={() => navigate(`/animals/${encodeURIComponent(animal.father!.id)}`)}>{animal.father.name}{animal.category === "reptiles" && animal.father.morph ? ` · ${animal.father.morph}` : ""}</button> : <strong>{getString(animal, "fatherDescription")}</strong>}</div>}
            {animal.originClutchId && <div className="detail-field"><span>{locale === "it" ? "Covata di provenienza" : "Source clutch"}</span><button className="text-link" onClick={() => navigate(`/clutches/${encodeURIComponent(animal.originClutchId!)}`)}>{locale === "it" ? "Apri covata" : "Open clutch"}</button></div>}
          </div>
          <p className="muted-note">{locale === "it" ? "La genealogia completa si esplora seguendo i collegamenti dei genitori, generazione dopo generazione." : "Explore the full pedigree by following parent links, generation by generation."}</p>
        </Panel>
        : <EmptyState title={locale === "it" ? "Genealogia non registrata" : "No genealogy recorded"} description={locale === "it" ? "Collega i genitori o la covata per consultare la provenienza dell'animale." : "Link parents or a clutch to explore the animal's lineage."} />}
      {getString(animal, "geneticsNotes").trim() && <Panel><PanelHeader title={t("genetics")} /><p className="detail-copy">{getString(animal, "geneticsNotes")}</p></Panel>}
      {getString(animal, "originDescription").trim() && <Panel><PanelHeader title={t("origin")} /><p className="detail-copy">{getString(animal, "originDescription")}</p></Panel>}
      </div>
    </div>}
    {tab === "reproduction" && animal.category === "reptiles" && <Panel>
      <PanelHeader title={t("traits")} action={<div className="inline-actions">
        <Button size="sm" variant="secondary" onClick={() => navigate("/genetics?animalId=" + encodeURIComponent(id))}>{locale === "it" ? "Gestisci genetica" : "Manage genetics"}</Button>
        {!isArchived && <Button onClick={() => openGeneticTrait()}><Icon name="plus" size={15} />{t("addGeneticTrait")}</Button>}
      </div>} />
      {traits.loading && !traits.data ? <LoadingState /> : traits.error ? <ErrorState message={traits.error.message} retry={traits.reload} /> : traits.data?.traits?.length ? traits.data.traits.map((trait) => (
        <div className="simple-row genetic-trait-row" key={trait.id}>
          <span className="simple-row-icon"><Icon name="leaf" /></span>
          <div className="genetic-trait-copy">
            <strong>{trait.traitName}</strong>
            <span>{trait.traitValue}{trait.genotype ? ` · ${trait.genotype}` : ""}{trait.inheritanceMode ? ` · ${trait.inheritanceMode}` : ""}</span>
            <div className="genetic-trait-evidence">
              {trait.certainty && <Badge tone={trait.certainty === "confirmed" ? "success" : trait.certainty === "visual" ? "info" : trait.certainty === "possible" ? "warning" : trait.certainty === "carrier" ? "primary" : "neutral"}>{({ confirmed: locale === "it" ? "Confermato" : "Confirmed", visual: locale === "it" ? "Visuale" : "Visual", possible: locale === "it" ? "Possibile" : "Possible", carrier: "Carrier", unverified: locale === "it" ? "Non verificato" : "Unverified" } as Record<string, string>)[trait.certainty] ?? trait.certainty}</Badge>}
              {trait.theoreticalGenotype && <small>{locale === "it" ? "Teorico" : "Theoretical"}: {trait.theoreticalGenotype}</small>}
              {trait.observedPhenotype && <small>{locale === "it" ? "Fenotipo osservato" : "Observed phenotype"}: {trait.observedPhenotype}</small>}
              {trait.confirmedGenotype && <small>{locale === "it" ? "Genotipo confermato" : "Confirmed genotype"}: {trait.confirmedGenotype}</small>}
            </div>
            <small>{t("geneticSourceAnimal")}: {trait.sourceAnimal
              ? trait.sourceAnimal.name + (trait.sourceAnimal.identifier ? " · " + trait.sourceAnimal.identifier : "")
              : t("geneticSourceUnknown")}</small>
            {trait.confidenceNote && <small>{t("geneticConfidenceNote")}: {trait.confidenceNote}</small>}
          </div>
          {!isArchived && <div className="row-actions">
            <IconButton label={t("edit")} onClick={() => openGeneticTrait(trait)}><Icon name="edit" size={15} /></IconButton>
            <IconButton label={t("delete")} onClick={() => void deleteGeneticTrait(trait)}><Icon name="trash" size={15} /></IconButton>
          </div>}
        </div>
      )) : <EmptyState title={locale === "it" ? "Nessun tratto genetico registrato" : "No genetic traits recorded"} description={locale === "it" ? "I tratti e i morph associati a questo esemplare compariranno qui quando li registri." : "Traits and morphs associated with this animal will appear here after you record them."} nextStep={locale === "it" ? "Aggiungi il nome del tratto e il valore osservato; fonte genetica e note di affidabilità sono facoltative." : "Add the trait name and observed value; genetic source and confidence notes are optional."} action={!isArchived ? <Button size="sm" onClick={() => openGeneticTrait()}><Icon name="plus" size={14} />{t("addGeneticTrait")}</Button> : undefined} />}
    </Panel>}

    {tab === "share" && <section className="animal-share-section">
      <div className="animal-share-back"><Button size="sm" variant="secondary" onClick={() => setTab("overview")}><Icon name="arrow-left" size={14} />{locale === "it" ? "Torna alla scheda" : "Back to profile"}</Button></div>
      <PublicSharePanel animalId={id} animalName={animalName} locale={locale} hasPhoto={Boolean(getString(animal, "photoUrl"))} resource={share.data?.share ?? null} reload={share.reload} show={show} onOpenQrTemplates={(value, filename, visibleFields, publicDescription, photoAvailable) => setQrTemplateRequest({ value, filename, visibleFields, publicDescription, publicPhotoAvailable: photoAvailable, kind: "public" })} />
    </section>}
    {hatchlingCareModal && <Modal title={locale === "it" ? "Prime cure del piccolo" : "Hatchling care milestones"} onClose={() => setHatchlingCareModal(false)}>
      <form className="form-stack" onSubmit={saveHatchlingCare}>
        <Field label={locale === "it" ? "Data prima alimentazione" : "First feeding date"}><Input type="date" value={hatchlingCareForm.firstFeedingAt} onChange={(e) => setHatchlingCareForm({ ...hatchlingCareForm, firstFeedingAt: e.target.value })} /></Field>
        <Field label={locale === "it" ? "Prima alimentazione accettata?" : "First feeding accepted?"}><Select value={hatchlingCareForm.firstFeedingAccepted} onChange={(e) => setHatchlingCareForm({ ...hatchlingCareForm, firstFeedingAccepted: e.target.value })}><option value="">{locale === "it" ? "Non registrato" : "Not recorded"}</option><option value="yes">{locale === "it" ? "Sì" : "Yes"}</option><option value="no">{locale === "it" ? "No" : "No"}</option></Select></Field>
        {animal.category === "reptiles" && <Field label={locale === "it" ? "Data prima muta" : "First shed date"}><Input type="date" value={hatchlingCareForm.firstShedAt} onChange={(e) => setHatchlingCareForm({ ...hatchlingCareForm, firstShedAt: e.target.value })} /></Field>}
        <Field label={locale === "it" ? "Pronto per cessione dal" : "Ready for rehoming from"}><Input type="date" value={hatchlingCareForm.readyForRehomingAt} onChange={(e) => setHatchlingCareForm({ ...hatchlingCareForm, readyForRehomingAt: e.target.value })} /></Field>
        <Field label={locale === "it" ? "Disponibilità alla cessione" : "Rehoming availability"}><Select value={hatchlingCareForm.availabilityStatus} onChange={(e) => setHatchlingCareForm({ ...hatchlingCareForm, availabilityStatus: e.target.value })}><option value="not_available">{locale === "it" ? "Non disponibile" : "Not available"}</option><option value="available">{locale === "it" ? "Disponibile" : "Available"}</option><option value="reserved">{locale === "it" ? "Riservato" : "Reserved"}</option><option value="transferred">{locale === "it" ? "Ceduto" : "Transferred"}</option></Select></Field>
        <Field label={locale === "it" ? "Stato di salute" : "Health status"}><Select value={hatchlingCareForm.healthStatus} onChange={(e) => setHatchlingCareForm({ ...hatchlingCareForm, healthStatus: e.target.value })}><option value="unknown">{locale === "it" ? "Non valutato" : "Unknown"}</option><option value="healthy">{locale === "it" ? "Regolare" : "Healthy"}</option><option value="monitoring">{locale === "it" ? "Da monitorare" : "Monitoring"}</option><option value="treatment">{locale === "it" ? "In trattamento" : "Under treatment"}</option></Select></Field>
        <Field label={locale === "it" ? "Note sanitarie" : "Health notes"}><Textarea rows={2} value={hatchlingCareForm.healthNotes} onChange={(e) => setHatchlingCareForm({ ...hatchlingCareForm, healthNotes: e.target.value })} /></Field>

        <Field label={t("notes")}><Textarea rows={3} value={hatchlingCareForm.notes} onChange={(e) => setHatchlingCareForm({ ...hatchlingCareForm, notes: e.target.value })} /></Field>
        <div className="modal-actions"><Button variant="secondary" type="button" onClick={() => setHatchlingCareModal(false)}>{t("cancel")}</Button><Button type="submit" disabled={hatchlingCareBusy}>{t("save")}</Button></div>
      </form>
    </Modal>}
    {traitModal && <Modal title={traitEdit ? t("editGeneticTrait") : t("addGeneticTrait")} onClose={() => setTraitModal(false)}>
      <form className="form-stack" onSubmit={saveGeneticTrait}>
        {traitError && <Alert tone="danger">{traitError}</Alert>}
        <Field label={t("traitName")}><Input required maxLength={160} value={traitForm.traitName} onChange={(e) => setTraitForm({ ...traitForm, traitName: e.target.value })} /></Field>
        <Field label={t("traitValue")}><Input required maxLength={240} value={traitForm.traitValue} onChange={(e) => setTraitForm({ ...traitForm, traitValue: e.target.value })} /></Field>
        <RemoteSelect
          label={t("geneticSourceAnimal")}
          value={traitForm.sourceAnimalId}
          onChange={(sourceAnimalId) => setTraitForm({ ...traitForm, sourceAnimalId })}
          endpoint="/animals"
          responseKey="animals"
          filters={{ status: "all" }}
          labelKey="name"
          secondaryKey="identifier"
          detailEndpoint={sourceAnimalDetailEndpoint}
          detailKey="animal"
          locale={locale}
        />
        {traitForm.sourceAnimalId === id && <Alert tone="danger">{t("geneticSelfSourceError")}</Alert>}
        <div className="form-grid">
          <Field label={locale === "it" ? "Modalità di ereditarietà" : "Inheritance mode"}>
            <Select value={traitForm.inheritanceMode} onChange={(e) => setTraitForm({ ...traitForm, inheritanceMode: e.target.value })}>
              <option value="">{locale === "it" ? "Non specificata" : "Not specified"}</option>
              <option value="autosomal_recessive">{locale === "it" ? "Recessiva autosomica" : "Autosomal recessive"}</option>
              <option value="incomplete_dominant">{locale === "it" ? "Dominanza incompleta / codominante" : "Incomplete dominance / codominant"}</option>
              <option value="dominant">{locale === "it" ? "Dominante" : "Dominant"}</option>
            </Select>
          </Field>
          <Field label={locale === "it" ? "Genotipo (es. Aa o allele1|allele2)" : "Genotype (e.g. Aa or allele1|allele2)"} hint={locale === "it" ? "Due alleli; usa | per nomi composti. Non dedurre il genotipo dal solo morph." : "Two alleles; use | for multi-character names. Never infer genotype from morph alone."}>
            <Input maxLength={25} value={traitForm.genotype} onChange={(e) => setTraitForm({ ...traitForm, genotype: e.target.value })} />
          </Field>
          <Field label={locale === "it" ? "Regole genotipo → fenotipo (JSON)" : "Genotype → phenotype rules (JSON)"} hint={locale === "it" ? 'Esempio: {"A|A":"Wild type","A|a":"Portatore","a|a":"Morph"}. Inserisci le stesse regole sui genitori dello stesso tratto.' : 'Example: {"A|A":"Wild type","A|a":"Carrier","a|a":"Morph"}. Use the same rules for both parents for this trait.'}>
            <Textarea rows={4} value={traitForm.phenotypeRules} onChange={(e) => setTraitForm({ ...traitForm, phenotypeRules: e.target.value })} placeholder='{"A|A":"Wild type","A|a":"Carrier","a|a":"Morph"}' />
          </Field>
          <Field label={locale === "it" ? "Attendibilità" : "Certainty"}>
            <Select value={traitForm.certainty} onChange={(e) => setTraitForm({ ...traitForm, certainty: e.target.value })}>
              <option value="confirmed">{locale === "it" ? "Confermato" : "Confirmed"}</option>
              <option value="carrier">{locale === "it" ? "Portatore noto" : "Known carrier"}</option>
              <option value="visual">{locale === "it" ? "Fenotipo osservato" : "Observed phenotype"}</option>
              <option value="possible">{locale === "it" ? "Possibile" : "Possible"}</option>
              <option value="unverified">{locale === "it" ? "Non verificato" : "Unverified"}</option>
            </Select>
          </Field>
        </div>
        <Field label={t("geneticConfidenceNote")} hint={t("geneticConfidenceHint")}>
          <Textarea rows={4} maxLength={10000} value={traitForm.confidenceNote} onChange={(e) => setTraitForm({ ...traitForm, confidenceNote: e.target.value })} />
        </Field>
        <div className="modal-actions">
          <Button variant="secondary" type="button" onClick={() => setTraitModal(false)}>{t("cancel")}</Button>
          <Button type="submit" disabled={traitBusy || traitForm.sourceAnimalId === id}>{traitBusy ? t("loading") : t("save")}</Button>
        </div>
      </form>
    </Modal>}
    {feedingEditEntry && <Modal title={t("edit")} onClose={() => setFeedingEditEntry(null)}>
      <form className="form-stack" onSubmit={saveFeedingEdit}>
        {feedingFormError && <Alert tone="danger">{feedingFormError}</Alert>}
        <Field label={t("feedingDate")}><Input required type="datetime-local" value={feedingEditForm.performedAt} onChange={(e) => setFeedingEditForm({ ...feedingEditForm, performedAt: e.target.value })} /></Field>
        <Field label={t("outcome")}><Select value={feedingEditForm.outcome} onChange={(e) => setFeedingEditForm({ ...feedingEditForm, outcome: e.target.value })}><option value="ate">{t("ate")}</option><option value="refused">{t("refused")}</option><option value="not_offered">{t("not_offered")}</option><option value="unknown">{t("feedingUnknown")}</option></Select></Field>
        <Field label={t("foodType")}><Input maxLength={120} value={feedingEditForm.foodType} onChange={(e) => setFeedingEditForm({ ...feedingEditForm, foodType: e.target.value })} /></Field>
        <Field label={t("foodSize")}><Input maxLength={120} value={feedingEditForm.foodSize} onChange={(e) => setFeedingEditForm({ ...feedingEditForm, foodSize: e.target.value })} /></Field>
        <Field label={`${t("foodWeight")} (${weightUnitLabel()})`}><Input type="number" min="0.01" step="0.01" value={feedingEditForm.foodWeightG} onChange={(e) => setFeedingEditForm({ ...feedingEditForm, foodWeightG: e.target.value })} /></Field>
        {animal.category === "reptiles" && <>
          <Field label={locale === "it" ? "Stato della preda" : "Prey condition"}><Select value={feedingEditForm.preyState} onChange={(e) => setFeedingEditForm({ ...feedingEditForm, preyState: e.target.value })}><option value="unknown">{locale === "it" ? "Non specificato" : "Unspecified"}</option><option value="frozen">{locale === "it" ? "Congelata" : "Frozen"}</option><option value="thawed">{locale === "it" ? "Scongelata" : "Thawed"}</option><option value="live">{locale === "it" ? "Viva" : "Live"}</option></Select></Field>
          <Field label={locale === "it" ? "Scarica dal magazzino" : "Deduct from inventory"} hint={locale === "it" ? "La giacenza viene scaricata se la preda è offerta (mangiata o rifiutata). Per kg e g la quantità suggerita deriva dal peso della preda." : "Stock is deducted when prey is offered (eaten or refused). For kg and g, the suggested quantity is derived from prey weight."}><Select value={feedingEditForm.inventoryItemId} onChange={(e) => { const selectedItem = preyInventory.data?.items.find((item) => item.id === e.target.value); setFeedingEditForm({ ...feedingEditForm, inventoryItemId: e.target.value, foodType: selectedItem && !feedingEditForm.foodType ? selectedItem.name : feedingEditForm.foodType, inventoryQuantity: selectedItem ? suggestedInventoryQuantity(selectedItem.unit, feedingEditForm.foodWeightG ? weightToGrams(feedingEditForm.foodWeightG) : null) : "" }); }}><option value="">{locale === "it" ? "Nessun collegamento" : "No inventory link"}</option>{(preyInventory.data?.items ?? []).map((item) => <option key={item.id} value={item.id}>{item.name} · {item.quantityOnHand} {item.unit}</option>)}</Select></Field>
          {feedingEditForm.inventoryItemId && <Field label={locale === "it" ? "Quantità da scaricare" : "Quantity to deduct"}><Input type="number" min="0.001" step="0.001" value={feedingEditForm.inventoryQuantity} onChange={(e) => setFeedingEditForm({ ...feedingEditForm, inventoryQuantity: e.target.value })} /></Field>}
        </>}

        <Field label={t("notes")}><Textarea rows={3} value={feedingEditForm.notes} onChange={(e) => setFeedingEditForm({ ...feedingEditForm, notes: e.target.value })} /></Field>
        <div className="modal-actions"><Button variant="secondary" type="button" onClick={() => setFeedingEditEntry(null)}>{t("cancel")}</Button><Button type="submit" disabled={feedingBusy}>{feedingBusy ? t("loading") : t("save")}</Button></div>
      </form>
    </Modal>}

    {recordKind && <Modal title={recordKind === "weight" ? t("addWeight") : recordKind === "shed" ? t("addShed") : t("addNote")} onClose={() => setRecordKind(null)}>
      <form className="form-stack" onSubmit={saveRecord}>{formError && <Alert tone="danger">{formError}</Alert>}
        <Field label={t("date")}><Input required type="date" value={recordForm.date} onChange={(e) => setRecordForm({ ...recordForm, date: e.target.value })} /></Field>
        {recordKind === "weight" && <Field label={`${t("weight")} (${animal.category === "dogs_cats" ? "kg" : weightUnitLabel()})`}><Input required type="number" min="0.01" step="0.01" value={recordForm.weight} onChange={(e) => setRecordForm({ ...recordForm, weight: e.target.value })} /></Field>}
        {recordKind === "shed" && <Field label={t("outcome")}><Select value={recordForm.outcome} onChange={(e) => setRecordForm({ ...recordForm, outcome: e.target.value })}><option value="complete">{locale === "it" ? "Completa" : "Complete"}</option><option value="partial">{locale === "it" ? "Parziale" : "Partial"}</option><option value="unknown">{t("unknown")}</option></Select></Field>}
        {recordKind === "note" && <><Field label={t("name")}><Input value={recordForm.title} onChange={(e) => setRecordForm({ ...recordForm, title: e.target.value })} /></Field><Field label={t("category")}><Input required value={recordForm.category} onChange={(e) => setRecordForm({ ...recordForm, category: e.target.value })} /></Field><Field label={t("notes")}><Textarea required rows={4} value={recordForm.body} onChange={(e) => setRecordForm({ ...recordForm, body: e.target.value })} /></Field></>}
        {recordKind !== "note" && <Field label={t("notes")}><Textarea rows={3} value={recordForm.notes} onChange={(e) => setRecordForm({ ...recordForm, notes: e.target.value })} /></Field>}
        <div className="modal-actions"><Button variant="secondary" type="button" onClick={() => setRecordKind(null)}>{t("cancel")}</Button><Button type="submit" disabled={busy}>{busy ? t("loading") : t("save")}</Button></div>
      </form>
    </Modal>}
    {dossierOpen && <AnimalDossierDialog
      animalId={id}
      animalName={animalName}
      locale={locale}
      onClose={() => setDossierOpen(false)}
      onManagePublicShare={() => { setDossierOpen(false); setTab("share"); }}
    />}
    {qrTemplateRequest && animal && <QrTemplateDialog
      open={true}
      onClose={() => setQrTemplateRequest(null)}
      value={qrTemplateRequest.value}
      filename={qrTemplateRequest.filename}
      details={{
        name: animal.name,
        identifier: animal.identifier,
        species: animal.species,
        morph: animal.morph,
        sex: t(animal.sex),
        birthDate: animal.birthDate ? formatDate(animal.birthDate, locale) : null,
      }}
      visibleFields={qrTemplateRequest.visibleFields}
      publicDescription={qrTemplateRequest.publicDescription}
      publicPhotoAvailable={qrTemplateRequest.publicPhotoAvailable}
      qrVisibility={qrTemplateRequest.kind === "public" ? "public" : "internal"}
      locale={locale}
      returnPath={`/animals/${encodeURIComponent(id)}${qrTemplateRequest.kind === "public" ? "?qr_template_kind=public" : ""}`}
      checkoutSessionId={qrTemplateRequest.checkoutSessionId}
      checkoutReturnStatus={qrTemplateRequest.checkoutReturnStatus}
    />}
    {toast}
  </div>;
}

function Detail({ label, value }: { label: string; value: string }) {
  return <div className="detail-field"><span>{label}</span><strong>{value || "—"}</strong></div>;
}

function formatAnimalWeight(weightG: number, locale: Locale, category?: string): string {
  if (category === "dogs_cats") {
    return (weightG / 1000).toLocaleString(locale === "it" ? "it-IT" : "en-GB", { maximumFractionDigits: 3 }) + " kg";
  }
  return formatWeight(weightG, locale);
}

function RecordList({ records, kind, locale, onEdit, onDelete, readOnly = false, category }: { records: CareRecordDto[]; readOnly?: boolean; kind: "weight" | "shed" | "note"; category?: string; locale: Locale; onEdit: (record: CareRecordDto) => void; onDelete: (record: CareRecordDto) => void }) {
  if (!records.length) return <EmptyState title={translate(locale, "noRecords")} />;
  return <div className="record-list">{records.map((record) => <div className="record-row" key={getString(record, "id")}><div><strong>{kind === "weight" ? formatAnimalWeight(Number(getString(record, "weightG")), locale, category) : kind === "shed" ? getString(record, "outcome") : getString(record, "title") || getString(record, "category")}</strong><small>{formatDate(kind === "weight" ? getString(record, "measuredAt") : getString(record, "occurredAt"), locale)}</small>{kind === "note" && <p>{getString(record, "body")}</p>}</div>{!readOnly && <div className="row-actions"><IconButton label={translate(locale, "edit")} onClick={() => onEdit(record)}><Icon name="edit" size={15} /></IconButton><IconButton label={translate(locale, "delete")} onClick={() => onDelete(record)}><Icon name="trash" size={15} /></IconButton></div>}</div>)}</div>;
}

function PublicSharePanel({ animalId, animalName, locale, hasPhoto, resource, reload, show, onOpenQrTemplates }: { animalId: string; animalName: string; locale: Locale; hasPhoto: boolean; resource: PublicShareDto | null; reload: () => void; show: (message: string) => void; onOpenQrTemplates: (value: string, filename: string, visibleFields: string[], publicDescription: string | null, photoAvailable: boolean) => void }) {
  const t = (key: string) => translate(locale, key);
  const share = resource;
  const visible = share?.visibleFields ?? ["name", "species", "morph"];
  const [fields, setFields] = useState<string[]>(visible);
  const [description, setDescription] = useState(getString(share, "publicDescription"));
  const [enabled, setEnabled] = useState(Boolean(share?.isEnabled));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const options = ["name", "species", "morph", "sex", "birthDate", "photo"];
  const url = getString(share, "url");
  const qr = useMemo(() => {
    if (!url) return null;
    try { return qrMatrix(url); } catch { return null; }
  }, [url]);
  useEffect(() => {
    setFields(visible);
    setDescription(getString(share, "publicDescription"));
    setEnabled(Boolean(share?.isEnabled));
  }, [share?.id, share?.isEnabled, share?.publicDescription, JSON.stringify(share?.visibleFields ?? [])]);
  async function save() {
    setBusy(true); setError("");
    try {
      if (share) await api.patch(`/public-shares/${getString(share, "id")}`, { visibleFields: fields, publicDescription: description || null, isEnabled: enabled });
      else await api.post(`/animals/${animalId}/public-share`, { visibleFields: fields, publicDescription: description || null, isEnabled: enabled });
      reload(); show(t("saveSuccess"));
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : t("operationFailed")); }
    finally { setBusy(false); }
  }
  async function revoke() {
    if (!share) return;
    const confirmed = await requestConfirmation({
      title: locale === "it" ? "Revoca link pubblico" : "Revoke public link",
      description: locale === "it"
        ? <>Vuoi revocare il link pubblico alla scheda di <strong>{animalName}</strong>? Chi lo possiede non potrà più visualizzarla.</>
        : <>Revoke the public link for <strong>{animalName}</strong>? Anyone with the link will no longer be able to view it.</>,
      confirmLabel: locale === "it" ? "Revoca link" : "Revoke link",
      cancelLabel: t("cancel")
    });
    if (!confirmed) return;
    try { await api.patch(`/public-shares/${getString(share, "id")}`, { revoke: true }); reload(); show(t("saveSuccess")); }
    catch (reason) { setError(reason instanceof ApiError ? reason.message : t("operationFailed")); }
  }
  return <Panel><PanelHeader title={t("publicShare")} description={locale === "it" ? "Scegli in modo esplicito quali campi rendere pubblici." : "Explicitly choose which fields can be shared publicly."} />
    {error && <Alert tone="danger">{error}</Alert>}
    <Field label={t("publicDescription")}><Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
    <div className="field"><span className="field-label">{t("visibleFields")}</span><div className="checkbox-grid">{options.map((field) => <label className="checkbox-field" key={field}><input type="checkbox" checked={fields.includes(field)} disabled={field === "photo" && !hasPhoto && !fields.includes("photo")} onChange={(e) => setFields(e.target.checked ? [...fields, field] : fields.filter((item) => item !== field))} />{t(field)}</label>)}</div></div>
    <label className="checkbox-field"><input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />{t("enableShare")}</label>
    <div className="inline-actions"><Button onClick={() => void save()} disabled={busy}>{busy ? t("loading") : t("save")}</Button>{share && <Button variant="danger" onClick={() => void revoke()}>{t("revokeShare")}</Button>}</div>
    {url && <div className="share-link-box"><span>{url}</span><Button size="sm" variant="secondary" onClick={() => { void navigator.clipboard.writeText(url).then(() => show(t("copied"))); }}><Icon name="copy" size={14} />{t("copyLink")}</Button><Button size="sm" variant="ghost" onClick={() => window.open(url, "_blank", "noopener,noreferrer")}><Icon name="external" size={14} />{t("publicPreview")}</Button></div>}
    {url && qr && <div className="qr-share">
      <div><strong>{locale === "it" ? "QR code della scheda" : "Profile QR code"}</strong>
        <small>{locale === "it" ? "Generato localmente nel browser, senza servizi esterni." : "Generated locally in your browser, without external services."}</small>
        <Button size="sm" variant="secondary" onClick={() => onOpenQrTemplates(url, "vivarqo-" + animalId + ".svg", visible, share?.publicDescription ?? null, hasPhoto)}><Icon name="download" size={14} />{locale === "it" ? "Personalizza e scarica" : "Choose print template"}</Button>
      </div>
      <svg className="share-qr" viewBox={"0 0 " + (qr.length + 8) + " " + (qr.length + 8)} role="img" aria-label={locale === "it" ? "Codice QR scheda animale" : "Animal profile QR code"} shapeRendering="crispEdges">
        <rect width={qr.length + 8} height={qr.length + 8} fill="#fff" />
        {qr.flatMap((row, y) => row.map((dark, x) => dark ? <rect key={x + "-" + y} x={x + 4} y={y + 4} width="1" height="1" fill="#183a34" /> : null))}
      </svg>
    </div>}
    {url && !qr && <Alert tone="warning">{locale === "it" ? "URL troppo lungo per il QR code integrato." : "The URL is too long for the built-in QR code."}</Alert>}
    <p className="muted-note">{locale === "it" ? "La pagina pubblica espone esclusivamente i campi della allowlist del backend." : "The public page exposes only fields allowed by the backend."}</p>
  </Panel>;
}