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

Tervezési elvek:
- **Separated concerns**: `routes/` (HTTP), `services/` (adathozás + összetett logika),
  `db/` (SQLite adatelérés), `utils/` (közös segédek).
- **Concurrency-limit** a stream-validáláshoz (`STREAM_VALIDATE_CONCURRENCY`, alap 8) és
  időtúllépés (`STREAM_VALIDATE_TIMEOUT_MS`, alap 8 s).
- **Streamelve egyesített EPG** – 100+ MB-os ország-EPG-k nem terhelik meg a memóriát.
- **Authentikáció-mentes** most, de a route-réteg miatt utólag egy middleware könnyen rakható
  az API elé.
- A validálás a konténer hálózatáról történik; geolockolt streamek a konténer nézőpontjából
  nem érhetőek el (ez nem külön kezelendő).

## Telepítés és futtatás

### 1. Image építése (multi-arch: amd64 + arm64)

Kulcs: első alkalommal hozz létre egy buildx-buildert:

```bash
docker buildx create --name multiarch --use
```

Aztán építs (egyszerre mindkét architektúrára):

```bash
docker buildx build \
  --platform linux/amd64,linux/arm64 \
  -t <felhasználó>/iptv-manager:latest \
  --push .
```

Ha csak a helyi gépre építenél (nem pusholsz registrybe):

```bash
docker buildx build --platform linux/arm64 -t iptv-manager:latest .
```

> Registrybe push nélkül nem tudsz két különböző architektúrájú image-et egyszerre
> loadolni a helyi dockeren; ilyenkor válassz egy konkrét platformot.

### 2. Futtatás docker-compose-zal

```bash
docker compose up -d
```

Alapesetben ez **`./data`** kötetre, **9898**-as portra és `PORT=9898` környezeti változóra épít.

### 3. Futtatás egyetlen paranccsal

```bash
docker run -d --name iptv-app \
  -p 9898:9898 \
  -v "$(pwd)/data:/data" \
  -e PORT=9898 \
  iptv-manager:latest
```

### 4. Lokális fejlesztés (Docker nélkül)

```bash
npm install
DATA_DIR=./data npm run dev      # backend :9898 + vite :5173
# vagy éleshez hasonló build:
DATA_DIR=./data npm run build && DATA_DIR=./data npm start
```

## Konfiguráció

A környezeti változókat a `docker-compose.yml`-ben vagy `docker run -e`-vel állíthatod:

| Változó | Alapértelmezés | Leírás |
| --- | --- | --- |
| `PORT` | `9898` | HTTP port (`EXPOSE 9898`-hoz igazítva) |
| `HOST` | `0.0.0.0` | Bind cím (a kimeneti URL-ekhez nem használt; mindig minden interfészen hallgat) |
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
4. **Beállítások** oldalon állíts be ütemezést, vagy nyomj **„Mindkettő generálása”** gombot.
5. A lejátszóba illeszd a `http://<szerver-ip>:9898/iptv.m3u` és
   `http://<szerver-ip>:9898/epg.xml` URL-eket.

## Hogyan működik a „Változások” fül?

Minden ország-betöltéskor az alkalmazás elmenti a forráslista **snapshotját** (az M3U alapján,
kulcs = `tvg-id` vagy URL). A következő betöltéskor összehasonlítja, és megmutatja az **új**
csatornákat és a forrásból azóta **eltűnt** csatornákat. A „Betöltés / frissítés” gomb
erővel újratölti a forrást.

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
