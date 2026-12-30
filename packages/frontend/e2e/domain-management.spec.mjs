import { dismissFirstVisitOverlays } from "./session-helpers.mjs";
import { enableAllAnimalCategories } from "./category-helpers.mjs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
const { test, expect } = await import(process.env.PLAYWRIGHT_TEST_MODULE);

const owner = { email: "e2e-owner@vivarqo.test", password: "Vivarqo-E2E-Only-2026!" };

async function signIn(page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  const responsePromise = page.waitForResponse((response) =>
    response.request().method() === "POST" &&
    new URL(response.url()).pathname === "/api/v1/auth/login"
  );
  await page.getByRole("button", { name: "Accedi" }).click();
  const response = await responsePromise;
  expect(response.status(), await response.text()).toBe(200);
  await page.waitForURL(/\/today(?:\?.*)?$/);
  await dismissFirstVisitOverlays(page);
}



async function captureProductScreenshot(page, fileName) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const directory = path.join("test-results", "product");
  await mkdir(directory, { recursive: true });
  await page.screenshot({
    path: path.join(directory, fileName),
    type: "jpeg",
    quality: 78,
  });
}

async function createAnimal(page, name, options = {}) {
  const result = await page.evaluate(async ({ name, options }) => {
    const category = options.category ?? "dogs_cats";
    const defaultProfiles = {
      reptiles: { brumation: "not_applicable" },
      fish: { waterType: "freshwater" },
      birds: { flightStatus: "unknown" },
      dogs_cats: { vaccinationStatus: "unknown" },
    };
    const csrf = await fetch("/api/v1/auth/csrf", { credentials: "same-origin" }).then((response) => response.json());
    const response = await fetch("/api/v1/animals", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf.csrfToken },
      body: JSON.stringify({
        name,
        species: options.species ?? "Cane meticcio",
        category,
        sex: options.sex ?? "unknown",
        domainProfile: options.domainProfile ?? defaultProfiles[category] ?? {},
      })
    });
    return { status: response.status, body: await response.json() };
  }, { name, options });
  expect(result.status, JSON.stringify(result.body)).toBe(201);
  return result.body.animal;
}


test("animal creation accepts empty category profiles and API PATCH cannot change category", async ({ page }) => {
  await signIn(page);
  await enableAllAnimalCategories(page);

  const missingProfileStatuses = await page.evaluate(async () => {
    const csrf = await fetch("/api/v1/auth/csrf", { credentials: "same-origin" }).then((response) => response.json());
    const categories = ["reptiles", "fish", "birds", "dogs_cats"];
    const results = await Promise.all(categories.map(async (category) => {
      const response = await fetch("/api/v1/animals", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf.csrfToken },
        body: JSON.stringify({
          name: "E2E empty profile " + category + " " + Date.now(),
          species: "Test species",
          category,
          domainProfile: {},
        }),
      });
      return { status: response.status, body: await response.json() };
    }));
    return results;
  });
  expect(missingProfileStatuses.map((item) => item.status)).toEqual([201, 201, 201, 201]);
  for (const result of missingProfileStatuses) expect(result.body.animal.domainProfile).toEqual({});

  const animal = await createAnimal(page, "E2E immutable category " + Date.now(), {
    category: "dogs_cats",
    domainProfile: { vaccinationStatus: "unknown" },
  });
  const result = await page.evaluate(async (animalId) => {
    const csrf = await fetch("/api/v1/auth/csrf", { credentials: "same-origin" }).then((response) => response.json());
    const response = await fetch("/api/v1/animals/" + encodeURIComponent(animalId), {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf.csrfToken },
      body: JSON.stringify({ category: "reptiles" }),
    });
    const persisted = await fetch("/api/v1/animals/" + encodeURIComponent(animalId), { credentials: "same-origin" })
      .then((item) => item.json());
    return { status: response.status, persisted };
  }, animal.id);
  expect(result.status).toBe(409);
  expect(result.persisted.animal.category).toBe("dogs_cats");
  expect(result.persisted.animal.domainProfile).toEqual({ vaccinationStatus: "unknown" });
});

test("dog and cat profiles are validated, displayed and partially editable", async ({ page }) => {
  await signIn(page);
  await enableAllAnimalCategories(page);
  const dog = await createAnimal(page, "Luna", {
    species: "Canis lupus familiaris",
    domainProfile: { animalType: "dog", breed: "Labrador", activityLevel: "high" },
  });
  const dogMotherName = "E2E mother " + Date.now();
  const dogFatherName = "E2E father " + Date.now();
  const dogMother = await createAnimal(page, dogMotherName, {
    species: "Canis lupus familiaris",
    sex: "female",
    domainProfile: { animalType: "dog", breed: "Labrador", vaccinationStatus: "unknown" },
  });
  const dogFather = await createAnimal(page, dogFatherName, {
    species: "Canis lupus familiaris",
    sex: "male",
    domainProfile: { animalType: "dog", breed: "Labrador", vaccinationStatus: "unknown" },
  });
  const cat = await createAnimal(page, "Micio", {
    species: "Felis catus",
    domainProfile: { animalType: "cat", breed: "Europeo", indoorOutdoor: "indoor" },
  });

  await page.goto("/animals/" + encodeURIComponent(dog.id));
  await expect(page.getByText("Cane", { exact: true })).toBeVisible();
  await expect(page.getByText("Alto", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Modifica scheda", exact: true }).click();
  const editDialog = page.getByRole("dialog");
  await expect(editDialog).toBeVisible();
  // Editing from the detail page must open the same three-step wizard as the list.
  await editDialog.getByRole("button", { name: "Continua", exact: true }).click();
  await editDialog.getByLabel("Razza").fill("Labrador Retriever");
  await editDialog.getByLabel("Livello di attività").selectOption("moderate");
  await editDialog.getByRole("button", { name: "Continua", exact: true }).click();
  const motherSearch = editDialog.getByLabel("Cerca seleziona dalla piattaforma").nth(0);
  const motherSelect = editDialog.getByRole("combobox", { name: "Seleziona dalla piattaforma" }).nth(0);
  await motherSearch.fill(dogMotherName);
  await expect(motherSelect.locator(`option[value="${dogMother.id}"]`)).toHaveCount(1);
  await motherSelect.selectOption(dogMother.id);
  const fatherSearch = editDialog.getByLabel("Cerca seleziona dalla piattaforma").nth(1);
  const fatherSelect = editDialog.getByRole("combobox", { name: "Seleziona dalla piattaforma" }).nth(1);
  await fatherSearch.fill(dogFatherName);
  await expect(fatherSelect.locator(`option[value="${dogFather.id}"]`)).toHaveCount(1);
  await fatherSelect.selectOption(dogFather.id);
  const saveResponse = page.waitForResponse((response) =>
    response.request().method() === "PATCH" &&
    new URL(response.url()).pathname === "/api/v1/animals/" + dog.id
  );
  await editDialog.getByRole("button", { name: "Salva modifiche", exact: true }).click();
  expect((await saveResponse).status()).toBe(200);
  await expect(page).toHaveURL(new RegExp("/animals/" + dog.id + "$"));
  const updatedDog = await page.context().request.get("http://127.0.0.1:4173/api/v1/animals/" + dog.id).then((response) => response.json());
  expect(updatedDog.animal.domainProfile).toMatchObject({
    animalType: "dog", breed: "Labrador Retriever", activityLevel: "moderate",
  });
  expect(updatedDog.animal).toMatchObject({
    motherAnimalId: dogMother.id,
    fatherAnimalId: dogFather.id,
  });

  await page.goto("/animals/" + encodeURIComponent(cat.id));
  await expect(page.getByText("Gatto", { exact: true })).toBeVisible();
  await expect(page.getByText("Solo in casa", { exact: true })).toBeVisible();

  const csrf = await page.evaluate(async () => fetch("/api/v1/auth/csrf", { credentials: "same-origin" }).then((response) => response.json()));
  const invalidCatPatch = await page.context().request.patch("http://127.0.0.1:4173/api/v1/animals/" + cat.id, {
    headers: { "X-CSRF-Token": csrf.csrfToken },
    data: { domainProfile: { activityLevel: "high" } },
  });
  expect(invalidCatPatch.status()).toBe(400);
  const preservedCat = await page.context().request.get("http://127.0.0.1:4173/api/v1/animals/" + cat.id).then((response) => response.json());
  expect(preservedCat.animal.domainProfile).toMatchObject({ animalType: "cat", breed: "Europeo", indoorOutdoor: "indoor" });

  await page.goto("/animals/" + encodeURIComponent(dog.id));
  await expect(page.getByText("Labrador Retriever", { exact: true })).toBeVisible();
  await captureProductScreenshot(page, "gestione-animali.jpg");
});

test("animal creation wizard guides category changes and saves an initial weight", async ({ page }) => {
  await signIn(page);
  await enableAllAnimalCategories(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/animals");

  await page.locator(".page-header .page-actions").getByRole("button", { name: "Nuovo animale", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("navigation", { name: "Passaggi della procedura" })).toBeVisible();

  await dialog.getByRole("button", { name: "Continua", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Inserisci il nome dell'animale");

  const name = "E2E Wizard Cat " + Date.now();
  await dialog.getByRole("textbox", { name: "Nome", exact: true }).fill(name);
  await dialog.getByRole("button", { name: /Cani/ }).click();
  await expect(dialog.getByRole("textbox", { name: /^Specie/ })).toHaveValue("Canis lupus familiaris");
  await dialog.getByRole("button", { name: "Continua", exact: true }).click();

  await dialog.locator("summary").filter({ hasText: "Completa i dettagli specifici della categoria (facoltativo)" }).click();
  await dialog.getByLabel("Razza").fill("Labrador");
  await dialog.getByLabel("Livello di attività").selectOption("high");
  await expect(dialog.getByLabel("Accesso all'esterno")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Indietro", exact: true }).click();

  await dialog.getByRole("button", { name: /Gatti/ }).click();
  await expect(dialog.getByRole("textbox", { name: /^Specie/ })).toHaveValue("Felis catus");
  await dialog.getByRole("button", { name: "Continua", exact: true }).click();
  await dialog.locator("summary").filter({ hasText: "Completa i dettagli specifici della categoria (facoltativo)" }).click();
  await expect(dialog.getByLabel("Razza")).toHaveValue("");
  await expect(dialog.getByLabel("Accesso all'esterno")).toBeVisible();
  await expect(dialog.getByLabel("Livello di attività")).toHaveCount(0);
  await dialog.getByLabel("Razza").fill("Europeo");
  await dialog.getByLabel("Accesso all'esterno").selectOption("indoor");
  await dialog.locator("summary").filter({ hasText: "Imposta posizione e sistemazione (facoltativo)" }).click();
  await dialog.getByLabel("Posizione libera / descrizione", { exact: true }).fill("Casa");
  await dialog.locator("summary").filter({ hasText: "Aggiungi peso e misure iniziali (facoltativo)" }).click();
  await dialog.getByLabel("Peso").fill("4.5");
  await dialog.getByLabel("Data delle misurazioni", { exact: true }).fill("2026-11-28");

  await dialog.getByRole("button", { name: "Indietro", exact: true }).click();
  await expect(dialog.getByRole("textbox", { name: "Nome", exact: true })).toHaveValue(name);
  await expect(dialog.getByRole("button", { name: /Gatti/ })).toHaveAttribute("aria-pressed", "true");
  await dialog.getByRole("button", { name: "Continua", exact: true }).click();
  await expect(dialog.getByLabel("Razza")).toHaveValue("Europeo");
  await expect(dialog.getByLabel("Peso")).toHaveValue("4.5");
  await dialog.getByRole("button", { name: "Continua", exact: true }).click();

  await expect(dialog.getByRole("heading", { name: "Controlla la scheda prima di salvarla" })).toBeVisible();
  const saveButton = dialog.getByRole("button", { name: "Salta dettagli e salva", exact: true });
  await expect(saveButton).toBeEnabled();
  const createRequest = page.waitForRequest((request) =>
    request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/animals"
  );
  const createResponse = page.waitForResponse((response) =>
    response.request().method() === "POST" && new URL(response.url()).pathname === "/api/v1/animals"
  );
  await saveButton.click();
  const [request, created] = await Promise.all([createRequest, createResponse]);
  expect(created.status(), await created.text()).toBe(201);
  const payload = request.postDataJSON();
  expect(payload).toMatchObject({
    name,
    category: "dogs_cats",
    species: "Felis catus",
    domainProfile: { animalType: "cat", breed: "Europeo", indoorOutdoor: "indoor" },
    locationLabel: "Casa",
    initialWeight: { weightG: 4500 },
  });
  expect(payload.initialWeight.measuredAt).toContain("2026-11-28");
  expect(payload.domainProfile).not.toHaveProperty("activityLevel");
  expect(payload.domainProfile).not.toHaveProperty("enclosure");
  expect(payload).not.toHaveProperty("morph");

  expect((await created.json()).animal.id).toBeTruthy();
  await expect(dialog).not.toBeVisible();
});


test("animal list supports multi-selection and atomic bulk weight records", async ({ page }) => {
  await signIn(page);
  await enableAllAnimalCategories(page);

  const firstName = "E2E Bulk animal A " + Date.now();
  const secondName = "E2E Bulk animal B " + Date.now();
  const firstAnimal = await createAnimal(page, firstName);
  const secondAnimal = await createAnimal(page, secondName);

  await page.goto("/animals");
  await page.getByLabel("Seleziona " + firstName).check();
  await page.getByLabel("Seleziona " + secondName).check();
  const bulkAction = page.getByRole("button", { name: "Registra peso/muta (2)" });
  await expect(bulkAction).toBeVisible();
  await bulkAction.click();

  const weightInputs = page.getByRole("dialog").locator('input[type="number"]');
  await expect(weightInputs).toHaveCount(2);
  await weightInputs.nth(0).fill("900");
  await weightInputs.nth(1).fill("1250");
  const responsePromise = page.waitForResponse((response) =>
    response.request().method() === "POST" &&
    new URL(response.url()).pathname === "/api/v1/care-records/bulk"
  );
  await page.getByRole("dialog").getByRole("button", { name: "Registra", exact: true }).click();
  const response = await responsePromise;
  expect(response.status(), await response.text()).toBe(201);
  const result = await response.json();
  expect(result.createdCount).toBe(2);
  expect(result.records.map((record) => ({ animalId: record.animalId, weightG: Number(record.weightG) })))
    .toEqual(expect.arrayContaining([
      { animalId: firstAnimal.id, weightG: 900 },
      { animalId: secondAnimal.id, weightG: 1250 },
    ]));
  await expect(page.getByRole("button", { name: "Registra peso/muta (2)" })).toHaveCount(0);
});


test("bulk animal creation respects each row category", async ({ page }) => {
  await signIn(page);
  await enableAllAnimalCategories(page);
  await page.goto("/animals");
  await page.getByRole("button", { name: "Inserimento multiplo" }).click();

  const stamp = Date.now();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();

  await dialog.getByLabel("Nome riga 1").fill("E2E Bulk reptile " + stamp);
  await dialog.getByLabel("Categoria riga 1").selectOption("reptiles");
  await dialog.getByLabel("Specie riga 1").fill("Python regius");
  await dialog.getByLabel("Sesso riga 1").selectOption("female");
  await dialog.getByLabel("Morph riga 1").fill("Pastel");

  await dialog.getByRole("button", { name: "Aggiungi riga", exact: true }).click();
  await dialog.getByLabel("Nome riga 2").fill("E2E Bulk fish " + stamp);
  await dialog.getByLabel("Categoria riga 2").selectOption("fish");
  await dialog.getByLabel("Specie riga 2").fill("Betta splendens");
  await dialog.getByLabel("Sesso riga 2").selectOption("unknown");

  const requestPromise = page.waitForRequest((request) =>
    request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/animals/bulk"
  );
  const responsePromise = page.waitForResponse((response) =>
    response.request().method() === "POST" && new URL(response.url()).pathname === "/api/v1/animals/bulk"
  );
  await dialog.getByRole("button", { name: "Conferma creazione", exact: true }).click();
  const request = await requestPromise;
  const response = await responsePromise;
  expect(response.status(), await response.text()).toBe(201);
  const created = request.postDataJSON().animals;
  expect(created.map((animal) => animal.category)).toEqual(["reptiles", "fish"]);
  expect(created.map((animal) => animal.name)).toEqual(["E2E Bulk reptile " + stamp, "E2E Bulk fish " + stamp]);
  expect(created[0].morph).toBe("Pastel");
});

test("companion animals do not expose reptile prey fields or shed actions", async ({ page }) => {
  await signIn(page);
  await enableAllAnimalCategories(page);
  const dog = await createAnimal(page, "E2E Companion care " + Date.now(), {
    domainProfile: { breed: "Labrador", allergies: "Polline", chronicConditions: "Nessuna" },
  });

  await page.goto("/feeding?create=1&animalId=" + encodeURIComponent(dog.id));
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Stato della preda", { exact: true })).toHaveCount(0);
  await expect(dialog.getByText("Collega preda all'inventario", { exact: true })).toHaveCount(0);

  const requestPromise = page.waitForRequest((request) =>
    request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/feeding-sessions"
  );
  const responsePromise = page.waitForResponse((response) =>
    response.request().method() === "POST" && new URL(response.url()).pathname === "/api/v1/feeding-sessions"
  );
  await dialog.getByRole("button", { name: "Registra sessione", exact: true }).click();
  const request = await requestPromise;
  const response = await responsePromise;
  expect(response.status(), await response.text()).toBe(201);
  const entry = request.postDataJSON().entries[0];
  expect(entry).not.toHaveProperty("preyState");
  expect(entry).not.toHaveProperty("inventoryItemId");

  await page.goto("/animals/" + encodeURIComponent(dog.id));
  await expect(page.getByRole("button", { name: "Registra muta", exact: true })).toHaveCount(0);
  await page.locator(".animal-section-tabs").getByRole("button", { name: "Salute e cura", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Registra muta", exact: true })).toHaveCount(0);

  await page.locator(".animal-section-tabs").getByRole("button", { name: "Panoramica", exact: true }).click();
  await expect(page.getByText("Labrador", { exact: true })).toBeVisible();
  await expect(page.getByText("Polline", { exact: true })).toBeVisible();

  const protectedRequests = await page.evaluate(async ({ animalId }) => {
    const csrf = await fetch("/api/v1/auth/csrf", { credentials: "same-origin" }).then((response) => response.json());
    async function request(path, method, body) {
      const response = await fetch("/api/v1" + path, {
        method,
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf.csrfToken },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    }
    const now = new Date().toISOString();
    return {
      getSheds: await request("/animals/" + animalId + "/sheds", "GET"),
      postShed: await request("/animals/" + animalId + "/sheds", "POST", { occurredAt: now, outcome: "complete" }),
      bulkShed: await request("/care-records/bulk", "POST", { kind: "shed", animalIds: [animalId], occurredAt: now, outcome: "complete" }),
      preyFields: await request("/feeding-sessions", "POST", {
        performedAt: now,
        entries: [{ animalId, outcome: "ate", preyState: "live" }],
      }),
    };
  }, { animalId: dog.id });
  expect(protectedRequests.getSheds.status).toBe(404);
  expect(protectedRequests.postShed.status).toBe(404);
  expect(protectedRequests.bulkShed.status).toBe(400);
  expect(protectedRequests.bulkShed.body.code).toBe("SHED_REPTILE_ONLY");
  expect(protectedRequests.preyFields.status).toBe(400);
  expect(protectedRequests.preyFields.body.code).toBe("CATEGORY_FIELD_NOT_ALLOWED");
});

test("aquariums, aviaries and companion-care records support editing and archival", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page);
  await enableAllAnimalCategories(page);

  const aquariumName = "Acquario principale";
  await page.goto("/aquariums");
  await page.getByRole("button", { name: "Nuovo acquario" }).click();
  const aquariumCreateDialog = page.getByRole("dialog", { name: "Nuovo acquario" });
  await aquariumCreateDialog.getByLabel("Nome").fill(aquariumName);
  await aquariumCreateDialog.getByLabel("Volume (L)").fill("120");
  await aquariumCreateDialog.getByRole("button", { name: "Salva acquario" }).click();
  const aquariumWorkspace = page.locator(".aquarium-overview-panel");
  await expect(aquariumWorkspace.getByRole("heading", { name: aquariumName, exact: true })).toBeVisible();
  const aquariumSelector = page.getByLabel("Acquario selezionato");
  const aquariumId = await aquariumSelector.inputValue();
  expect(aquariumId).toBeTruthy();
  await captureProductScreenshot(page, "acquari.jpg");
  await aquariumWorkspace.getByRole("button", { name: "Modifica", exact: true }).click();
  const aquariumEditDialog = page.getByRole("dialog", { name: "Modifica acquario" });
  await aquariumEditDialog.getByRole("textbox", { name: "Nome", exact: true }).fill(aquariumName + " updated");
  await aquariumEditDialog.getByRole("button", { name: "Salva acquario", exact: true }).click();
  await expect(aquariumWorkspace.getByRole("heading", { name: aquariumName + " updated", exact: true })).toBeVisible();
  const archiveAquariumResponse = page.waitForResponse((response) =>
    response.request().method() === "DELETE" &&
    new URL(response.url()).pathname === "/api/v1/aquariums/" + aquariumId
  );
  await aquariumWorkspace.getByRole("button", { name: "Archivia", exact: true }).click();
  const archiveAquariumDialog = page.getByRole("dialog", { name: "Archivia acquario" });
  await archiveAquariumDialog.getByRole("button", { name: "Archivia", exact: true }).click();
  expect((await archiveAquariumResponse).status()).toBe(204);
  await expect(aquariumWorkspace).toHaveCount(0);

  const aviaryName = "Voliera principale";
  await page.goto("/aviaries");
  await page.getByRole("button", { name: "Nuova voliera" }).click();
  const aviaryCreateDialog = page.getByRole("dialog", { name: "Nuova voliera" });
  await aviaryCreateDialog.getByLabel("Nome").fill(aviaryName);
  await aviaryCreateDialog.getByLabel("Capienza (numero di uccelli)").fill("8");
  await aviaryCreateDialog.getByRole("button", { name: "Crea voliera" }).click();
  const aviaryWorkspace = page.locator(".aviary-overview-panel");
  await expect(aviaryWorkspace.getByRole("heading", { name: aviaryName, exact: true })).toBeVisible();
  const aviarySelector = page.getByLabel("Voliera selezionata");
  const aviaryId = await aviarySelector.inputValue();
  expect(aviaryId).toBeTruthy();
  await captureProductScreenshot(page, "voliere.jpg");
  const aviaryActions = page.locator(".aviary-overflow-menu");
  await aviaryActions.locator("summary").click();
  await aviaryActions.getByRole("button", { name: "Modifica", exact: true }).click();
  const aviaryEditDialog = page.getByRole("dialog", { name: "Modifica voliera" });
  await aviaryEditDialog.getByRole("textbox", { name: "Nome", exact: true }).fill(aviaryName + " updated");
  await aviaryEditDialog.getByRole("button", { name: "Salva modifiche" }).click();
  await expect(aviaryWorkspace.getByRole("heading", { name: aviaryName + " updated", exact: true })).toBeVisible();
  if (!(await aviaryActions.evaluate((details) => details.open))) {
    await aviaryActions.locator("summary").click();
  }
  await expect(aviaryActions.getByRole("button", { name: "Archivia", exact: true })).toBeVisible();
  const archiveAviaryResponse = page.waitForResponse((response) =>
    response.request().method() === "DELETE" &&
    new URL(response.url()).pathname === "/api/v1/aviaries/" + aviaryId
  );
  await aviaryActions.getByRole("button", { name: "Archivia", exact: true }).click();
  const archiveAviaryDialog = page.getByRole("dialog", { name: "Archivia voliera" });
  await archiveAviaryDialog.getByRole("button", { name: "Archivia", exact: true }).click();
  expect((await archiveAviaryResponse).status()).toBe(204);
  await expect(aviaryWorkspace).toHaveCount(0);

  const animalName = "Milo";
  const companionAnimal = await createAnimal(page, animalName);
  await page.goto("/companion-care");
  const companionSelector = page.getByLabel("Animale");
  await expect(companionSelector).toBeVisible();
  await companionSelector.selectOption(companionAnimal.id);
  await expect(companionSelector).toHaveValue(companionAnimal.id);
  const careForm = page.locator(".companion-form-disclosure");
  await careForm.locator("summary").click();
  await expect(careForm).toHaveAttribute("open", "");
  await careForm.getByLabel("Descrizione").fill("Vaccinazione annuale");
  await careForm.getByLabel("Data evento").fill("2026-11-26");
  const careCreatedResponse = page.waitForResponse((response) =>
    response.request().method() === "POST" &&
    new URL(response.url()).pathname === "/api/v1/companion-care"
  );
  await careForm.getByRole("button", { name: "Registra evento" }).click();
  const careResponse = await careCreatedResponse;
  expect(careResponse.status(), await careResponse.text()).toBe(201);
  const createdCare = await careResponse.json();
  expect(createdCare.record.animalId).toBe(companionAnimal.id);
  // The care timeline renders each record as an article. Use its semantic role
  // rather than the obsolete .ecosys-reading class from the former layout.
  const record = page.getByRole("article").filter({ hasText: "Vaccinazione annuale" });
  await expect(record).toHaveCount(1);
  await expect(record).toBeVisible();
  await captureProductScreenshot(page, "cani-gatti.jpg");
  await record.getByRole("button", { name: "Modifica" }).click();
  await expect(careForm).toHaveAttribute("open", "");
  await careForm.getByLabel("Descrizione").fill("Vaccinazione aggiornata");
  await careForm.getByRole("button", { name: "Salva modifiche" }).click();
  const updatedRecord = page.getByRole("article").filter({ hasText: "Vaccinazione aggiornata" });
  await expect(updatedRecord).toHaveCount(1);
  await expect(updatedRecord).toBeVisible();
  const deleteCareResponse = page.waitForResponse((response) =>
    response.request().method() === "DELETE" &&
    new URL(response.url()).pathname === "/api/v1/companion-care/" + createdCare.record.id
  );
  await updatedRecord.getByRole("button", { name: "Elimina" }).click();
  const deleteCareDialog = page.getByRole("dialog", { name: "Elimina evento sanitario" });
  await deleteCareDialog.getByRole("button", { name: "Elimina evento", exact: true }).click();
  expect((await deleteCareResponse).status()).toBe(200);
  await expect(updatedRecord).toHaveCount(0);
});


test("dogs and cats can track mating, pregnancy and litter outcomes", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page);
  await enableAllAnimalCategories(page);

  const stamp = Date.now();
  const female = await createAnimal(page, "E2E Mother " + stamp, { sex: "female" });
  const male = await createAnimal(page, "E2E Father " + stamp, { sex: "male" });
  const differentSpeciesMale = await createAnimal(page, "E2E Other species " + stamp, {
    sex: "male",
    species: "Felis catus",
    domainProfile: { animalType: "cat" },
  });

  await page.goto("/companion-reproduction");
  await page.getByRole("button", { name: "Nuovo accoppiamento" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();

  const femaleSelect = page.getByLabel("Femmina / madre");
  const maleSelect = page.getByLabel("Maschio / padre");
  await expect(femaleSelect.locator('option[value="' + female.id + '"]')).toHaveCount(1);
  await expect(maleSelect.locator('option[value="' + male.id + '"]')).toHaveCount(1);
  await femaleSelect.selectOption(female.id);
  await expect(maleSelect.locator('option[value="' + differentSpeciesMale.id + '"]')).toHaveCount(0);
  await maleSelect.selectOption(male.id);
  await page.getByLabel("Data accoppiamento").fill("2026-11-20");
  await page.getByLabel("Stato").selectOption("pregnant");
  await page.getByLabel("Data conferma gravidanza").fill("2026-11-24");
  await page.getByLabel("Data presunta del parto").fill("2027-01-20");

  const createdResponse = page.waitForResponse((response) =>
    response.request().method() === "POST" && new URL(response.url()).pathname === "/api/v1/companion-reproductions"
  );
  await page.getByRole("button", { name: "Salva registro" }).click();
  const created = await createdResponse;
  expect(created.status(), await created.text()).toBe(201);
  const createdBody = await created.json();
  expect(createdBody.record.femaleAnimalId).toBe(female.id);
  expect(createdBody.record.maleAnimalId).toBe(male.id);

  const pregnantCard = page.locator(".companion-reproduction-record-card").filter({ hasText: "Gravidanza confermata" });
  await expect(pregnantCard).toBeVisible();
  await expect(page.locator(".companion-reproduction-due-card")).toContainText("20 gen 2027");

  await pregnantCard.locator(".companion-reproduction-menu > summary").click();
  await pregnantCard.getByRole("button", { name: "Modifica" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByLabel("Stato").selectOption("delivered");
  await expect(page.getByLabel("Data conferma gravidanza")).toHaveValue("2026-11-24");
  await page.getByLabel("Data del parto").fill("2027-01-18");
  await page.getByLabel("Cuccioli totali").fill("4");
  await page.getByLabel("Nati vivi", { exact: true }).fill("4");
  await page.getByLabel("Nati morti", { exact: true }).fill("1");
  await page.getByRole("button", { name: "Salva registro" }).click();
  await expect(page.getByRole("alert")).toContainText("non possono superare");

  await page.getByLabel("Nati morti", { exact: true }).fill("0");
  const updatedResponse = page.waitForResponse((response) =>
    response.request().method() === "PATCH" &&
    new URL(response.url()).pathname === "/api/v1/companion-reproductions/" + createdBody.record.id
  );
  await page.getByRole("button", { name: "Salva registro" }).click();
  const updated = await updatedResponse;
  expect(updated.status(), await updated.text()).toBe(200);
  const updatedBody = await updated.json();
  expect(updatedBody.record.status).toBe("delivered");
  expect(updatedBody.record.totalBorn).toBe(4);
  expect(updatedBody.record.liveBorn).toBe(4);

  const deliveredCard = page.locator(".companion-reproduction-record-card").filter({ hasText: "Parto completato" });
  await expect(deliveredCard).toBeVisible();
  await expect(deliveredCard.locator(".companion-reproduction-counts")).toContainText("4");
  await deliveredCard.locator(".companion-reproduction-menu > summary").click();
  const deleteReproductionResponse = page.waitForResponse((response) =>
    response.request().method() === "DELETE" &&
    new URL(response.url()).pathname === "/api/v1/companion-reproductions/" + createdBody.record.id
  );
  await deliveredCard.getByRole("button", { name: "Elimina" }).click();
  const deleteReproductionDialog = page.getByRole("dialog", { name: "Elimina registro riproduttivo" });
  await deleteReproductionDialog.getByRole("button", { name: "Elimina registro", exact: true }).click();
  expect((await deleteReproductionResponse).status()).toBe(204);
  await expect(deliveredCard).toHaveCount(0);
});

test("captures the real genetics workspace for the product gallery", async ({ page }) => {
  await signIn(page);
  await enableAllAnimalCategories(page);

  const animal = await createAnimal(page, "Aurora", {
    category: "reptiles",
    species: "Python regius",
    sex: "female",
    domainProfile: { brumation: "not_applicable" },
  });

  const trait = await page.evaluate(async (animalId) => {
    const csrf = await fetch("/api/v1/auth/csrf", { credentials: "same-origin" })
      .then((response) => response.json());
    const response = await fetch("/api/v1/animals/" + encodeURIComponent(animalId) + "/genetic-traits", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf.csrfToken },
      body: JSON.stringify({
        traitName: "Morph osservato",
        traitValue: "Pastel",
        certainty: "visual",
        observedPhenotype: "Pattern Pastel",
        confidenceNote: "Esempio dimostrativo per la galleria pubblica.",
      }),
    });
    return { status: response.status, body: await response.json() };
  }, animal.id);
  expect(trait.status, JSON.stringify(trait.body)).toBe(201);

  await page.goto("/genetics?animalId=" + encodeURIComponent(animal.id));
  await expect(page.getByRole("heading", { name: "Genetica", exact: true })).toBeVisible();
  await expect(page.getByText("Morph osservato", { exact: true })).toBeVisible();
  await expect(page.getByText("Pastel", { exact: true })).toBeVisible();
  await captureProductScreenshot(page, "genetica.jpg");
});
