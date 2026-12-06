/**
 * Enable all animal categories through the real account-settings controls.
 * The page exposes categories as labelled checkboxes, not buttons.
 */
export async function enableAllAnimalCategories(page) {
  await page.goto("/settings/categories");

  for (const name of ["Pesci", "Uccelli", "Cani e gatti"]) {
    const checkbox = page.getByRole("checkbox", {
      name: `Seleziona ${name}`,
      exact: true,
    });
    await checkbox.check();
  }

  await page.getByRole("button", {
    name: "Conferma selezione",
    exact: true,
  }).click();
  await page.waitForURL(/\/settings(?:\?.*)?$/);
}
