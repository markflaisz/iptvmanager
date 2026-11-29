# IPTV & EPG Manager

Önállóan futtatható IPTV-lejátszólista és EPG-generátor. A webfelületen országról
országra böngészve választhatsz csatornákat az [iptv-org](https://github.com/iptv-org/iptv) repertoárjából,
szerkesztheted a nevüket és EPG-azonosítójukat, majd az alkalmazás legenerálja:

- **`/data/iptv.m3u`** – a kiválasztott (élő) csatornák szűrt lejátszólistája
- **`/data/epg.xml`** – a kiválasztott országok EPG-inek egyesített XMLTV-állománya

A fájlok a szerveren letöltésre is elérhetők: `http://<szerver-ip>:9898/iptv.m3u` és
`http://<szerver-ip>:9898/epg.xml`.

## Főbb funkciók

| Oldal | Funkciók |
| --- | --- |
| **Beállítások** (`/settings`) | szerver IP felülírás, külső playlist/EPG-forrás URL-ek, restart gomb, M3U/EPG generálási ütemezés (óra), „Generálás most”, fájl-URL-ek, utolsó generálások / hibák |
| **Csatornák** (`/channels`) | többszörös országválasztás, stream-validálás, élő csatornák listája + hozzáadás, „Változások” fül (új / eltűnt) |
| **Szerkesztés** (`/edit`) | megjelenítési név, stream-link, EPG ID (automatikus tippelés + ellenőrzés), logó felülírás, stream-ek újraellenőrzése |

Adatforrások:
- Csatornák: `https://iptv-org.github.io/iptv/countries/{cc}.m3u` (+ `PLAYLISTS.md` országlista)
- EPG: `https://www.open-epg.com/app/epgfetch.php` → Open-EPG országonkénti `.xml.gz` guide-ok

Az EPG-stratégia: a generálás meghatározza a kiválasztott csatornák országait, **csak azokhoz**
az országokhoz tölti le az EPG-t, és **egyesíti** őket. Az egyesített EPG csak a kiválasztott
(aktív) csatornák `channel` és `programme` elemeit tartalmazza (a `tvg-id` / EPG ID alapján
szűrve) – így a fájl kicsi marad, és a lejátszó is gyorsan tud illeszteni.

## Architektúra

```
┌──────────────────────────────────────────────────────────────┐
│  Konténer (Docker)                                           │
│  ┌──────────────┐  ┌──────────────────────────────────────┐  │
│  │  React SPA   │←─│  Fastify (Node 20 + TypeScript)     │  │
│  │ (dist/)      │  │  routes → services → repositories    │  │
│  └──────────────┘  └──────────────────────────────────────┘  │
│                       │          │          │                │
│                  szolgáltatások │   ütemező │  SQLite         │
│                  (iptv-org,      │  (setInterval)  (WAL)     │
│                   epg-org,       │                           │
│                   validátor,     │                           │
│                   m3u/XML generátor)                         │
│                                                              │
│  /data  (volume)                                             │
│   ├── app.db                (beállítások, kiválasztottak,    │
│   │                          snapshotok, EPG-inventár)        │
│   ├── iptv.m3u              (kimenet)                        │
│   ├── epg.xml               (kimenet)                        │
│   └── cache/                (countries, playlists, guides,   │
│                              epg/{cc}.xml)                    │
└──────────────────────────────────────────────────────────────┘
```

## Telepítés és futtatás

## Futtatás docker-compose-zal

```bash
docker run -d --name iptv-app \
  -p 9898:9898 \
  -v "$(pwd)/data:/data" \
  -e PORT=9898 \
  iptv-manager:latest
```

## Konfiguráció

A környezeti változókat a `docker-compose.yml`-ben vagy `docker run -e`-vel állíthatod:

| Változó | Alapértelmezés | Leírás |
| --- | --- | --- |
| `PORT` | `9898` | HTTP port (`EXPOSE 9898`-hoz igazítva) |
| `HOST` | `0.0.0.0` | Figyelési cím; alapértelmezés szerint minden IPv4 interfész |
| `DATA_DIR` | `/data` | Perzisztencia-könyvtár (volume) |
| `OVERRIDE_HOST_IP` | – | Ha az automatikus IP-érzékelés nem jó, kézzel megadható |
| `STREAM_VALIDATE_CONCURRENCY` | `8` | Párhuzamos stream-ellenőrzések |
| `STREAM_VALIDATE_TIMEOUT_MS` | `8000` | Egy stream ellenőrzésének időtúllépése |
| `PLAYLIST_CACHE_MAX_AGE_MIN` | `30` | Ország-lejátszólisták cache-e (perc) |
| `GUIDE_CACHE_MAX_AGE_HOURS` | `6` | Open-EPG guides-lista cache (óra) |
| `LOG_LEVEL` | `info` | `debug` / `info` / `warn` / `error` |

> Az EPG XML-fájlokat a generálás **minden alkalommal frissen tölti le** a
> `https://www.open-epg.com`-ről (gzip-ben, ~7x kisebb). Ha egy ország EPG-je
> hálózati hiba miatt nem tölthető le, akkor a `/data/cache/epg/` alatt
> tárolt legutóbbi példányt használja visszaesésként.

## Használat lépésről lépésre

1. Nyisd meg a UI-t: `http://<szerver-ip>:9898`
2. **Csatornák** oldalon válassz országot(ka)t, tölts be, és add hozzá a kívánt csatornákat
   (csak a valós időben elérhető streamek jelennek meg).
3. **Szerkesztés** oldalon szerkesztheted a nevet, kérhetsz EPG ID javaslatokat (a legutóbb
   egyesített EPG-ből), vagy beírhatod kézzel az EPG ID-t (mentéskor ellenőrzött).
   Az **EPG ellenőrzés** fül jelzi a megszűnt ID-ket és a műsoradat nélküli csatornákat.
   A **Figyelmen kívül hagyás** gombbal mellőzött csatornák külön dobozba kerülnek,
   és a következő generálásoknál nem számítanak EPG-hibának. A mellőzés tartósan
   mentődik; az **Ellenőrzés visszaállítása** gombbal bármikor visszavonható.
   Az **EPG ID-k automatikus hozzárendelése** gomb az egyértelmű névegyezéseket menti
   a friss forráslistából; a bizonytalan találatokat kézzel kell kiválasztani.
   Hozzárendelés után generáld újra az M3U-t és az EPG-t.
4. **Beállítások** oldalon állíts be ütemezést, vagy nyomj **„Mindkettő generálása”** gombot.
5. A lejátszóba illeszd a `http://<szerver-ip>:9898/iptv.m3u` és
   `http://<szerver-ip>:9898/epg.xml` URL-eket.

Az automatikus és kézi EPG-generálás frissen tölti le a guide-listát és az országok EPG-it,
majd ellenőrzi a mentett ID-ket. A mentett hozzárendelések csak kézi szerkesztéssel vagy a
fenti gombbal változnak. Hibás ID vagy hiányzó műsoradat esetén a generálás figyelmeztetést
ad; az elérhető csatornák műsorújságát továbbra is elkészíti. Sikeres M3U-generálás nem
törli az EPG figyelmeztetéseit.

Az ütemezett M3U-generálás az aktív kiválasztott csatornák országainak forráslistáját is
frissíti, így a Csatornák oldali „Utolsó betöltés” dátuma és a Változások oldal naprakész.

## Hogyan működik a „Változások” fül?

Minden ország-betöltéskor az alkalmazás elmenti a forráslista **snapshotját** (az M3U alapján,
kulcs = `tvg-id` vagy URL). A következő betöltéskor összehasonlítja, és megmutatja az **új**
csatornákat és a forrásból azóta **eltűnt** csatornákat. A „Betöltés / frissítés” gomb
erővel újratölti a forrást.

Az ütemezett M3U-generáláskor letöltött teljes országlisták ugyanebbe a változásnaplóba
kerülnek, kézi betöltés nélkül. A Változások oldal az utolsó listaellenőrzés idejét és
a forráslista csatornaszámát is mutatja, akkor is, ha nem történt változás. Az oldal
30 másodpercenként és az ablakra visszatéréskor frissíti az adatokat.

## Fejlesztési megjegyzések

- **EPG ID azonosítás**: az iptv-org `tvg-id` (pl. `ATV.hu@SD`) és az EPG XML id-je
  (pl. `ATV.hu`) sokszor nem egyezik; a javaslat-motort a nevek normalizálására
  (token-Jaccard + felirategy-ezés) építettük, de a végleges döntés a felhasználónál van.
- **Restart**: a gomb folyamaton belül újraépíti a Fastify-példányt és újraérzékeli az IP-t –
  nem igényli a konténer újraindítását.
- **Perzisztencia**: minden a `/data`/`app.db`-ben van (SQLite WAL módban); cache-k a
  `/data/cache` alatt.

## Licenc

MIT
