import { useEffect, useMemo, useState } from "react";
import { api, ApiError } from "../../lib/api";
import { getLocationDescendantIds, getLocationPath } from "./location-tree";
import { AnimalManagementPanel } from "./AnimalManagementPanel";
import type { Locale } from "../../lib/domain";
import { Badge, EmptyState, Icon, LoadingState, PageHeader, Panel, PanelHeader, Alert } from "../../components/ui";
import "./ReptileSpacesPage.css";

type EnvironmentProfile = {
  temperatureMinC?: number | null;
  temperatureMaxC?: number | null;
  humidityMinPct?: number | null;
  humidityMaxPct?: number | null;
  lighting?: string | null;
  photoperiodHours?: number | null;
  notes?: string | null;
};
type Location = {
  id: string;
  name: string;
  kind: string;
  parentId: string | null;
  isActive: boolean;
  sortOrder: number;
  environmentProfile?: EnvironmentProfile | null;
};
type Animal = { id: string; name: string; species: string; identifier?: string | null; locationId?: string | null };

function range(min: number | null | undefined, max: number | null | undefined, suffix: string, locale: Locale): string | null {
  if (min == null && max == null) return null;
  const format = (value: number) => new Intl.NumberFormat(locale === "it" ? "it-IT" : "en-GB", { maximumFractionDigits: 1 }).format(value);
  if (min != null && max != null) return format(min) + "–" + format(max) + suffix;
  return format((min ?? max)! ) + suffix;
}

function EnvironmentSummary({ profile, locale }: { profile?: EnvironmentProfile | null; locale: Locale }) {
  const values = [
    range(profile?.temperatureMinC, profile?.temperatureMaxC, " °C", locale),
    range(profile?.humidityMinPct, profile?.humidityMaxPct, " %", locale),
  ].filter((value): value is string => Boolean(value));
  if (!values.length) return null;
  return <span className="reptile-space-environment"><Icon name="thermometer" size={13} />{values.join(" · ")}</span>;
}

export function ReptileSpacesPage({ locale, navigate }: { locale: Locale; navigate: (path: string) => void }) {
  const it = locale === "it";
  const [locations, setLocations] = useState<Location[]>([]);
  const [animals, setAnimals] = useState<Animal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      const [locationResult, firstPage] = await Promise.all([
        api.get<{ locations: Location[] }>("/animals/locations"),
        api.get<{ animals: Animal[]; pagination?: { totalPages: number } }>("/animals?page=1&pageSize=100&status=active&category=reptiles"),
      ]);
      const allAnimals = [...firstPage.animals];
      for (let page = 2; page <= (firstPage.pagination?.totalPages ?? 1); page += 1) {
        const next = await api.get<{ animals: Animal[] }>("/animals?page=" + page + "&pageSize=100&status=active&category=reptiles");
        allAnimals.push(...next.animals);
      }
      if (!active) return;
      setLocations(locationResult.locations.filter((location) => ["room", "rack", "shelf", "container"].includes(location.kind)));
      setAnimals(allAnimals);
    }
    void load().catch((reason: unknown) => {
      if (!active) return;
      setError(reason instanceof ApiError ? reason.message : (it ? "Non è stato possibile caricare gli spazi." : "Could not load spaces."));
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [it]);

  const byParent = useMemo(() => {
    const result = new Map<string, Location[]>();
    for (const location of locations) {
      if (!location.parentId) continue;
      const children = result.get(location.parentId) ?? [];
      children.push(location);
      result.set(location.parentId, children);
    }
    for (const children of result.values()) children.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, locale));
    return result;
  }, [locations, locale]);

  const animalsByLocation = useMemo(() => {
    const result = new Map<string, Animal[]>();
    for (const animal of animals) {
      if (!animal.locationId) continue;
      const assigned = result.get(animal.locationId) ?? [];
      assigned.push(animal);
      result.set(animal.locationId, assigned);
    }
    return result;
  }, [animals]);

  const rooms = useMemo(() => locations
     .filter((location) => location.kind === "room" && (!location.parentId || !locations.some((parent) => parent.id === location.parentId)))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, locale)), [locations, locale]);

  function countAnimals(locationId: string): number {
    const descendants = new Set(getLocationDescendantIds(locations, locationId));
    return animals.filter((animal) => animal.locationId && descendants.has(animal.locationId)).length;
  }

  function pathOf(locationId: string): string {
    return getLocationPath(locations, locationId, it ? "Non assegnata" : "Unassigned");
  }

  const rackCount = locations.filter((location) => location.kind === "rack").length;
  const shelfCount = locations.filter((location) => location.kind === "shelf").length;
  const terrariumCount = locations.filter((location) => location.kind === "container").length;
  const assignedCount = animals.filter((animal) => Boolean(animal.locationId)).length;

  function syncManagementData(nextLocations: Location[], nextAnimals: Animal[]) {
    setLocations(nextLocations);
    setAnimals(nextAnimals);
    setLoading(false);
    setError("");
  }

  return (
    <div className="page-stack reptile-spaces-page">
      <PageHeader
        eyebrow={it ? "GESTIONE RETTILI" : "REPTILE MANAGEMENT"}
        title={it ? "Spazi e terrari" : "Spaces and enclosures"}
        description={it
          ? "Organizza le stanze, visualizza rack e ripiani, assegna ogni esemplare al proprio terrario o contenitore."
          : "Organise rooms, view racks and shelves, and assign each animal to its enclosure or container."}
      />

      <div className="reptile-space-metrics" aria-label={it ? "Riepilogo spazi" : "Space summary"}>
        <div className="reptile-space-metric"><span>{it ? "Rack" : "Racks"}</span><strong>{rackCount}</strong></div>
        <div className="reptile-space-metric"><span>{it ? "Ripiani" : "Shelves"}</span><strong>{shelfCount}</strong></div>
        <div className="reptile-space-metric"><span>{it ? "Terrari / box" : "Enclosures / boxes"}</span><strong>{terrariumCount}</strong></div>
        <div className="reptile-space-metric"><span>{it ? "Esemplari collocati" : "Animals assigned"}</span><strong>{assignedCount} / {animals.length}</strong></div>
      </div>

      <Panel className="reptile-space-board">
        <PanelHeader
          title={it ? "Vista degli spazi" : "Space overview"}
          description={it
            ? "La disposizione segue la gerarchia stanza → rack → ripiano → terrario / box. Seleziona un animale per aprire la sua scheda."
            : "The layout follows room → rack → shelf → enclosure / box. Select an animal to open its profile."}
        />
        {error && <Alert tone="danger">{error}</Alert>}
        {loading ? <LoadingState /> : rooms.length === 0 ? (
          <EmptyState
            title={it ? "Non hai ancora creato una stanza" : "No rooms created yet"}
            description={it ? "Crea una stanza e aggiungi i rack, i ripiani e i terrari che utilizzi." : "Create a room, then add the racks, shelves and enclosures you use."}
          />
        ) : (
          <div className="reptile-space-rooms">
            {rooms.map((room) => {
              const racks = (byParent.get(room.id) ?? []).filter((location) => location.kind === "rack");
              const roomAnimalCount = countAnimals(room.id);
              return (
                <section className={"reptile-space-room" + (!room.isActive ? " is-inactive" : "")} key={room.id}>
                  <header className="reptile-space-room-heading">
                    <div className="reptile-space-room-icon"><Icon name="warehouse" size={20} /></div>
                    <div className="reptile-space-heading-copy">
                      <span className="reptile-space-eyebrow">{it ? "STANZA" : "ROOM"}</span>
                      <h3>{room.name}</h3>
                      <small>{roomAnimalCount} {it ? (roomAnimalCount === 1 ? "esemplare" : "esemplari") : (roomAnimalCount === 1 ? "animal" : "animals")}</small>
                    </div>
                    {!room.isActive && <Badge tone="warning">{it ? "Inattiva" : "Inactive"}</Badge>}
                  </header>
                  <EnvironmentSummary profile={room.environmentProfile} locale={locale} />
                  {racks.length === 0 ? (
                    <p className="reptile-space-empty-note">{it ? "Nessun rack in questa stanza. Aggiungilo nella gestione qui sotto." : "No racks in this room. Add one in the management section below."}</p>
                  ) : (
                    <div className="reptile-space-racks">
                      {racks.map((rack, rackIndex) => {
                        const shelves = (byParent.get(rack.id) ?? []).filter((location) => location.kind === "shelf");
                        const rackAnimalCount = countAnimals(rack.id);
                        const directRackAnimals = animalsByLocation.get(rack.id) ?? [];
                        return (
                          <article className={"reptile-rack-card" + (!rack.isActive ? " is-inactive" : "")} key={rack.id}>
                            <header className="reptile-rack-heading">
                              <div className="reptile-rack-number"><Icon name="layout-grid" size={18} /><span>{it ? "RACK" : "RACK"} {String(rackIndex + 1).padStart(2, "0")}</span></div>
                              <div className="reptile-rack-heading-copy">
                                <h4>{rack.name}</h4>
                                <small>{rackAnimalCount} {it ? (rackAnimalCount === 1 ? "esemplare" : "esemplari") : (rackAnimalCount === 1 ? "animal" : "animals")}</small>
                              </div>
                              {!rack.isActive && <Badge tone="warning">{it ? "Inattivo" : "Inactive"}</Badge>}
                            </header>
                            <EnvironmentSummary profile={rack.environmentProfile} locale={locale} />
                            {shelves.length === 0 ? (
                              <p className="reptile-space-empty-note">{it ? "Aggiungi i ripiani per organizzare i singoli terrari." : "Add shelves to organise individual enclosures."}</p>
                            ) : (
                              <div className="reptile-rack-shelves">
                                {shelves.map((shelf, shelfIndex) => {
                                  const containers = (byParent.get(shelf.id) ?? []).filter((location) => location.kind === "container");
                                  const directShelfAnimals = animalsByLocation.get(shelf.id) ?? [];
                                  return (
                                    <section className="reptile-rack-shelf" key={shelf.id}>
                                      <header className="reptile-rack-shelf-heading">
                                        <span className="reptile-shelf-index">{String(shelfIndex + 1).padStart(2, "0")}</span>
                                        <strong>{shelf.name}</strong>
                                        <small>{countAnimals(shelf.id)} {it ? "esemplari" : "animals"}</small>
                                      </header>
                                      <EnvironmentSummary profile={shelf.environmentProfile} locale={locale} />
                                      {containers.length > 0 ? (
                                        <div className="reptile-enclosure-grid">
                                          {containers.map((container, containerIndex) => {
                                            const occupants = animalsByLocation.get(container.id) ?? [];
                                            return (
                                              <article className={"reptile-enclosure-slot" + (!container.isActive ? " is-inactive" : "")} key={container.id}>
                                                <div className="reptile-enclosure-slot-top">
                                                  <span className="reptile-enclosure-index">{String(containerIndex + 1).padStart(2, "0")}</span>
                                                  <strong>{container.name}</strong>
                                                  {!container.isActive && <Badge tone="warning">{it ? "Inattivo" : "Inactive"}</Badge>}
                                                </div>
                                                <EnvironmentSummary profile={container.environmentProfile} locale={locale} />
                                                {occupants.length ? (
                                                  <div className="reptile-enclosure-animals">
                                                    {occupants.map((animal) => (
                                                      <button type="button" key={animal.id} onClick={() => navigate("/animals/" + animal.id)} title={animal.species}>
                                                        <Icon name="snake" size={13} /><span>{animal.name}</span>
                                                      </button>
                                                    ))}
                                                  </div>
                                                ) : <span className="reptile-enclosure-vacant">{it ? "Vuoto" : "Empty"}</span>}
                                              </article>
                                            );
                                          })}
                                        </div>
                                      ) : (
                                        <p className="reptile-space-empty-note">{it ? "Nessun terrario / box configurato su questo ripiano." : "No enclosures configured on this shelf."}</p>
                                      )}
                                      {directShelfAnimals.length > 0 && (
                                        <div className="reptile-space-direct-animals">
                                          <small>{it ? "Assegnati direttamente al ripiano" : "Assigned directly to shelf"}</small>
                                          {directShelfAnimals.map((animal) => <button type="button" key={animal.id} onClick={() => navigate("/animals/" + animal.id)}>{animal.name}</button>)}
                                        </div>
                                      )}
                                    </section>
                                  );
                                })}
                              </div>
                            )}
                            {directRackAnimals.length > 0 && (
                              <div className="reptile-space-direct-animals">
                                <small>{it ? "Assegnati direttamente al rack" : "Assigned directly to rack"}</small>
                                {directRackAnimals.map((animal) => <button type="button" key={animal.id} onClick={() => navigate("/animals/" + animal.id)}>{animal.name}</button>)}
                              </div>
                            )}
                            <small className="reptile-rack-path">{pathOf(rack.id)}</small>
                          </article>
                        );
                      })}
                    </div>
                  )}
                  {(animalsByLocation.get(room.id) ?? []).length > 0 && (
                    <div className="reptile-space-direct-animals">
                      <small>{it ? "Assegnati direttamente alla stanza" : "Assigned directly to room"}</small>
                      {(animalsByLocation.get(room.id) ?? []).map((animal) => <button type="button" key={animal.id} onClick={() => navigate("/animals/" + animal.id)}>{animal.name}</button>)}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
        <div className="reptile-space-environment-note">
          <Icon name="thermometer" size={19} />
          <div>
            <strong>{it ? "Parametri ambientali" : "Environmental settings"}</strong>
            <p>{it
              ? "Gli intervalli di temperatura e umidità mostrati sono valori obiettivo configurati per la posizione, non letture in tempo reale. Per acquisire misurazioni automatiche serve collegare un sistema di sensori compatibile."
              : "The temperature and humidity ranges shown are target values configured for each location, not live readings. Automatic measurements require a compatible sensor system."}</p>
          </div>
        </div>
      </Panel>

      <AnimalManagementPanel locale={locale} scope="reptiles" onDataChange={syncManagementData} />
    </div>
  );
}
