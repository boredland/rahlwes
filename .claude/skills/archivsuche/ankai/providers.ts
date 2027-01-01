import { apertusAdapter } from './adapters/apertus.ts'
import { arcinsysAdapter, arcinsysNiAdapter, arcinsysShAdapter } from './adapters/arcinsys.ts'
import { arolsenAdapter } from './adapters/arolsen.ts'
import { ehriAdapter } from './adapters/ehri.ts'
import { jmfCollectionAdapter } from './adapters/jmf-collection.ts'
import { kalliopeAdapter } from './adapters/kalliope.ts'
import { shoahFrankfurtAdapter } from './adapters/shoah-frankfurt.ts'
import { yadVashemAdapter } from './adapters/yad-vashem.ts'
import { hmfAdapter } from './adapters/hmf.ts'
import { cjhAdapter } from './adapters/cjh.ts'
import { digibaeckAdapter } from './adapters/digibaeck.ts'
import { nliAdapter } from './adapters/nli.ts'
import { imjAdapter } from './adapters/imj.ts'
import { internetArchiveAdapter, internetArchiveFullTextAdapter } from './adapters/internet-archive.ts'
import { museumDigitalAdapter } from './adapters/museum-digital.ts'
import { ddbArchivesAdapter, ddbMuseumsAdapter, dhmAdapter } from './adapters/ddb.ts'
import { zeitungenAdapter } from './adapters/zeitungen.ts'
import { bundesarchivAdapter } from './adapters/bundesarchiv.ts'
import { gazetteAdapter } from './adapters/gazette.ts'
import { memorialShoahAdapter } from './adapters/memorial-shoah.ts'
import { adressbuecherAdapter } from './adapters/adressbuecher.ts'
import { verlustlistenAdapter } from './adapters/verlustlisten.ts'
import { annoAdapter } from './adapters/anno.ts'
import { hebisAdapter } from './adapters/hebis.ts'
import { oestaAdapter } from './adapters/oesta.ts'
import { openarchievenAdapter } from './adapters/openarchieven.ts'
import { ushmmAdapter } from './adapters/ushmm.ts'
import { holocaustCzAdapter } from './adapters/holocaust-cz.ts'
import { roseVallandAdapter } from './adapters/rose-valland.ts'
import { agorhaAdapter } from './adapters/agorha.ts'
import { dodisAdapter } from './adapters/dodis.ts'
import { ajrAdapter } from './adapters/ajr.ts'
import { schweizAdapter } from './adapters/schweiz.ts'
import { oorlogsbronnenAdapter } from './adapters/oorlogsbronnen.ts'
import { epidatAdapter } from './adapters/epidat.ts'
import { europeanaAdapter } from './adapters/europeana.ts'
import { staedelAdapter } from './adapters/staedel.ts'
import { lagisAdapter } from './adapters/lagis.ts'
import { personenlexikonAdapter } from './adapters/personenlexikon.ts'
import { hanauAdapter } from './adapters/hanau.ts'
import { kasselAdapter } from './adapters/kassel.ts'
import { jmberlinAdapter } from './adapters/jmberlin.ts'
import { saarlandAdapter } from './adapters/saarland.ts'
import { makAdapter } from './adapters/mak.ts'
import { ubffmAdapter } from './adapters/ubffm.ts'
import { proveanaAdapter } from './adapters/proveana.ts'
import { lostArtAdapter } from './adapters/lostart.ts'
import { nsdapKarteiAdapter } from './adapters/nsdap-kartei.ts'
import { linkOutBuilders } from './adapters/linkouts.ts'
import { gedenkbuchAdapter } from './adapters/gedenkbuch.ts'
import type { LinkOutBuilder } from './lib/gateway.ts'
import type { ArchiveAdapter, ProviderInfo } from './types.ts'

/**
 * The single provider catalog — the one place a data source is registered.
 *
 * To add a provider: implement an `ArchiveAdapter` in `adapters/` (or a `LinkOutBuilder`
 * for a deep-link-only source), then list it below. The fan-out and the `archivsuche`
 * skill's `--quellen` both read from here, so the choice offered cannot drift from what
 * is queried.
 *
 * Order is the display and interleave order.
 */
export const recordProviders: ArchiveAdapter[] = [
  ehriAdapter,
  arcinsysAdapter,
  arcinsysNiAdapter,
  arcinsysShAdapter,
  apertusAdapter,
  saarlandAdapter,
  bundesarchivAdapter,
  ddbArchivesAdapter,
  gedenkbuchAdapter,
  shoahFrankfurtAdapter,
  yadVashemAdapter,
  oestaAdapter,
  verlustlistenAdapter,
  adressbuecherAdapter,
  holocaustCzAdapter,
  memorialShoahAdapter,
  ushmmAdapter,
  oorlogsbronnenAdapter,
  openarchievenAdapter,
  schweizAdapter,
  jmfCollectionAdapter,
  personenlexikonAdapter,
  lagisAdapter,
  epidatAdapter,
  kalliopeAdapter,
  arolsenAdapter,
  // Collections (objects, books, photographs) rather than person records.
  hmfAdapter,
  cjhAdapter,
  digibaeckAdapter,
  nliAdapter,
  imjAdapter,
  staedelAdapter,
  makAdapter,
  kasselAdapter,
  hanauAdapter,
  jmberlinAdapter,
  dhmAdapter,
  ddbMuseumsAdapter,
  ubffmAdapter,
  proveanaAdapter,
  lostArtAdapter,
  roseVallandAdapter,
  agorhaAdapter,
  museumDigitalAdapter,
  europeanaAdapter,
  zeitungenAdapter,
  hebisAdapter,
  annoAdapter,
  gazetteAdapter,
  dodisAdapter,
  ajrAdapter,
  internetArchiveAdapter,
  internetArchiveFullTextAdapter,
  // Only when a search names it (`onRequestOnly`).
  nsdapKarteiAdapter,
]

export const linkOutProviders: LinkOutBuilder[] = linkOutBuilders

/** Catalog metadata, safe to hand out by the sources endpoint. */
export const providerCatalog: ProviderInfo[] = [
  ...recordProviders.map((a) => ({
    id: a.id,
    label: a.label,
    kind: a.role,
    ...(a.onRequestOnly ? { onRequestOnly: true } : {}),
  })),
  ...linkOutProviders.map((b) => ({ id: b.id, label: b.label, kind: 'linkout' as const })),
]

/** Record/authority sources a search can be narrowed to. */
export const selectableSources: ProviderInfo[] = providerCatalog.filter((p) => p.kind !== 'linkout')
