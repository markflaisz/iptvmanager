# IPTV & EPG Manager

Saját szerveren futtatható alkalmazás IPTV-csatornák kiválasztásához és személyre szabott
lejátszólista készítéséhez. A webfelületen szerkesztheted a csatornaneveket, a streamek
címét, az EPG-azonosítókat és a csatornasorrendet. Az M3U-lejátszólista és az XMLTV
műsorújság kézzel vagy ütemezetten is frissíthető.

A csatornalisták alapértelmezett forrása az [iptv-org](https://github.com/iptv-org/iptv),
a műsoradatoké az [Open-EPG](https://www.open-epg.com/). Külön csatornaforrásként
az onlinestream.live is kiválasztható.

| Kimenet | Elérési cím |
| --- | --- |
| M3U-lejátszólista | `http://<szerver-ip>:9898/iptv.m3u` |
| XMLTV műsorújság | `http://<szerver-ip>:9898/epg.xml` |

## Telepítés Docker Compose-zal

A futtatáshoz Docker és a Docker Compose bővítmény szükséges. Az image
`linux/amd64` és `linux/arm64` platformra készül.

Hozz létre egy `docker-compose.yml` fájlt az alábbi tartalommal, vagy használd
a projektben található [Compose-fájlt](docker-compose.yml):

```yaml
services:
  iptv-org-manager:
    image: markflaisz/iptvmanager:latest
    container_name: iptv-org-manager
    environment:
      - TZ=Europe/Budapest
    ports:
      - '9898:9898'
    network_mode: bridge
    volumes:
      - data:/data
    restart: unless-stopped

volumes:
  data:
    name: iptv-org-manager
```

Indítás a Compose-fájlt tartalmazó könyvtárból:

```bash
docker compose up -d
```

A webfelület címe: `http://<szerver-ip>:9898`.

Az adatokat az `iptv-org-manager` nevű Docker-kötet tárolja. Saját mappa használatához
a szolgáltatás `volumes` bejegyzését cseréld `./data:/data` értékre.

### Frissítés és image-címkék

```bash
docker compose pull
docker compose up -d
```

A frissítés megtartja az adatkönyvtár tartalmát. A `latest` tag változása önmagában
nem frissíti a már futó konténert; ehhez a fenti parancsok szükségesek.

| Tag | Jelentés |
| --- | --- |
| `markflaisz/iptvmanager:latest` | A legutóbbi sikeresen publikált build. |
| `markflaisz/iptvmanager:YYYYMMDD` | Az adott nap legutóbbi sikeresen publikált buildje, budapesti dátummal; például `20261203`. |

Minden sikeres publikálás mindkét taget ugyanarra az image-re állítja. Az aznapi tag
újabb build esetén felülíródik, a korábbi napok tagjei megmaradnak. Adott napi változat
használatához írd át a Compose-fájlban a `latest` taget a kívánt dátumra.

## A webfelület használata

| Oldal | Mire használható? |
| --- | --- |
| **Beállítások** | Szerver IP-címe, kimeneti URL-ek, generálási időközök, EPG-időablak, EPG-forrás, kézi generálás és szerver-újraindítás. |
| **Csatornák** | Országok és csatornaforrás kiválasztása, listák betöltése, keresés, csatornák hozzáadása és eltávolítása. |
| **Szerkesztés** | Csatornanevek, streamcímek, EPG ID-k és logók módosítása, streamellenőrzés, EPG-ellenőrzés és csatornasorrend. |
| **Változások** | Az országlistákban megjelent és eltűnt csatornák követése, egyenkénti vagy csoportos hozzáadás és eltávolítás. |

1. A **Csatornák** oldalon válaszd ki az országokat, majd töltsd be a listáikat.
   Kézi betöltéskor az alkalmazás ellenőrzi a streameket, és az elérhető csatornákat
   kínálja fel hozzáadásra. Az onlinestream.live kínálatához válts csatornaforrást.
2. Add hozzá a kívánt csatornákat. A **Szerkesztés** oldalon módosítsd a neveket,
   ellenőrizd az EPG ID-ket, és állítsd be a sorrendet. A sorrend kézzel, ABC szerint
   vagy a One, Direct One és Telekom mintája alapján is kialakítható.
3. Az **EPG ID-k automatikus hozzárendelése** gombbal mentsd az egyértelmű
   hozzárendeléseket. Ha még nincs EPG-azonosítólista, előbb indíts EPG-generálást.
   A fennmaradó problémákat az **EPG ellenőrzés** fülön rendezheted.
4. A **Beállítások** oldalon állítsd be a generálás időközeit és az EPG-időablakot,
   majd mentsd a beállításokat. Az **M3U + EPG generálása** gombbal azonnal
   elkészítheted mindkét fájlt.
5. Másold a lejátszólista és az EPG URL-jét az IPTV-lejátszódba. Ha a megjelenített
   IP-cím nem érhető el a lejátszóról, a **Szerver IP** mezőben add meg a szerver
   helyi hálózati IP-címét.

A csatornák vagy az EPG-hozzárendelések módosítása után generáld újra a fájlokat,
hogy a lejátszó is a mentett változtatásokat kapja.

## Automatikus frissítés

Az M3U és az EPG generálása külön időközzel ütemezhető, órában megadva. A `0` érték
kikapcsolja az adott fájl automatikus generálását. Az időzítés a szerver indulásakor,
illetve a beállítások mentésekor újraindul; az első automatikus futás a beállított
időköz elteltével történik.

**M3U-generáláskor** az alkalmazás frissen letölti azoknak az országoknak a teljes
iptv-org csatornalistáját, amelyekből már van hozzáadott csatorna. Elmenti a listákat
és az eltéréseket, megpróbálja helyreállítani az inaktív csatornák streamcímét,
majd ellenőrzi az aktív csatornákat. A kimeneti M3U-ba az ellenőrzéskor elérhető
streamek kerülnek. A hozzáadott, aktív onlinestream.live csatornák streamcímét is frissíti.

**EPG-generáláskor** az aktív csatornák országaihoz tartozó teljes EPG-forrásokat tölti
le, majd a mentett EPG ID-k és a beállított időablak alapján elkészíti a szűrt XMLTV-t.
A guide-listát és a műsoradatokat minden generáláskor megpróbálja frissíteni.
Sikertelen letöltéskor a korábbi helyi példányt használja, ha van ilyen; a műsoradatok
ilyen pótlását figyelmeztetés jelzi.

Az ország kijelölése önmagában nem indít automatikus listafrissítést: az adott
országból csatornát is hozzá kell adni. Az EPG-generálás a műsoradatokat frissíti;
az országok M3U-forráslistáinak frissítése az M3U-generálás része.

### EPG-ellenőrzés és mellőzés

Az **EPG ellenőrzés** fül jelzi a hiányzó vagy megszűnt EPG ID-ket, valamint azokat
a csatornákat, amelyekhez a beállított időablakban nincs műsoradat.

- Az automatikus hozzárendelés csak egyértelmű névegyezés esetén ment új ID-t.
  A bizonytalan találatokat kézzel kell kiválasztani.
- A generálás önmagában nem módosítja a mentett EPG ID-ket.
- A **Figyelmen kívül hagyás** gombbal mellőzött csatornák külön dobozba kerülnek.
  Nem számítanak EPG-hibának, és az automatikus ID-hozzárendelés is kihagyja őket.
  A mellőzés tartósan mentődik; az **Ellenőrzés visszaállítása** gombbal visszavonható.

Figyelmeztetés esetén az elérhető műsoradatokból továbbra is elkészülhet az `epg.xml`.
A lábléc **EPG utolsó** időpontja a legutóbbi teljesen hibamentes generálást mutatja,
így figyelmeztetéses futás után régebbi dátum maradhat ott, mint a fájl frissítési ideje.

### Változások követése

A kézi ország-betöltés és az automatikus M3U-generálás ugyanabba a változásnaplóba
menti az országlisták eltéréseit. Az összehasonlítás a csatornák forrásazonosítója
alapján történik: ez a forrás `tvg-id` értéke, ennek hiányában a stream URL-je.

A **Változások** oldal országonként mutatja az új és eltűnt csatornákat, az utolsó
listaellenőrzés idejét és a forráslista csatornaszámát. Jelzi, ha a legutóbbi ellenőrzés
nem hozott változást; az előzménylista csak az eltérést hozó betöltéseket tartalmazza.
Az oldal 30 másodpercenként és az ablakra visszatéréskor frissül.

## Adatok tárolása

Az alkalmazás adatai a konténer `/data` könyvtárában maradnak meg:

| Fájl vagy könyvtár | Tartalom |
| --- | --- |
| `app.db` | Beállítások, hozzáadott csatornák, sorrend, EPG-mellőzések, országlisták és változásnapló. |
| `app.db-wal`, `app.db-shm` | Az SQLite működéséhez tartozó napló- és indexfájlok; az adatbázis automatikusan kezeli őket. |
| `iptv.m3u` | Az elkészített lejátszólista. |
| `epg.xml` | Az elkészített XMLTV műsorújság. |
| `cache/` | Letöltött forráslisták, EPG-adatok és egyéb gyorsítótárazott adatok. |

Üres adatkönyvtár esetén az indítószkript bemásolja a [docker/data-template](docker/data-template)
tartalmát. A mellékelt sablon az `app.db`, `app.db-wal` és `app.db-shm` fájlokat
tartalmazza, ezért az első induláskor is lehetnek előre mentett beállítások és csatornák.
Meglévő adatkönyvtár esetén ezt a másolást kihagyja.

Biztonsági mentéshez állítsd le a konténert, és mentsd a teljes adatkönyvtárat.
A `-wal` és `-shm` fájlokat futó alkalmazás mellett ne töröld.

## Környezeti változók

A generálás időközei, az EPG-időablak és a megjelenített IP a webfelületen állíthatók.
A konténer további beállításai környezeti változókkal adhatók meg:

| Változó | Alapértelmezés | Leírás |
| --- | --- | --- |
| `PORT` | `9898` | Az alkalmazás HTTP-portja a konténeren belül. |
| `HOST` | `0.0.0.0` | Figyelési cím; alapértelmezés szerint minden IPv4 interfész. |
| `DATA_DIR` | `/data` | Az adatkönyvtár helye. |
| `OVERRIDE_HOST_IP` | Nincs | A kimeneti URL-ek IP-címének felülírása. A webfelületen megadott Szerver IP elsőbbséget élvez. |
| `STREAM_VALIDATE_CONCURRENCY` | `8` | Egyszerre ellenőrzött streamek száma. |
| `STREAM_VALIDATE_TIMEOUT_MS` | `8000` | Egy streamellenőrzési HTTP-kérés időkorlátja ezredmásodpercben. |
| `PLAYLIST_CACHE_MAX_AGE_MIN` | `30` | A gyorsítótárazott országlisták érvényessége percben. |
| `GUIDE_CACHE_MAX_AGE_HOURS` | `6` | A gyorsítótárazott EPG-forráslista érvényessége órában. |
| `LOG_LEVEL` | `info` | Naplózási szint: `debug`, `info`, `warn` vagy `error`. |

A `HOST` nem a lejátszóba másolandó IP-cím: a figyelési címet és a megjelenített
URL-ek IP-címét az alkalmazás külön kezeli. A mellékelt Compose-fájl a `TZ` változót
`Europe/Budapest` értékre állítja.

## Docker Hub-publikálás

A [GitHub Actions workflow](.github/workflows/publish-docker-image.yaml) a `main`
ágra történő minden push után AMD64 és ARM64 image-et épít, majd sikeres build
esetén publikálja a napi és a `latest` taget. A napi tag nem jelent napi időzített
buildet: a workflow-t a push indítja.

A GitHub-tároló **Settings → Secrets and variables → Actions** részében két
repository secret szükséges:

| Secret | Érték |
| --- | --- |
| `DOCKERHUB_USERNAME` | A publikálásra jogosult Docker Hub-felhasználónév. |
| `DOCKERHUB_TOKEN` | A Docker Hubra feltöltéshez használható hozzáférési token. |

A workflow image-nevét a push-t indító GitHub-felhasználó és a tároló neve adja;
ennél a projektnél ez `markflaisz/iptvmanager`. Más fiókban vagy átnevezett tárolóval
a workflow `images` beállítását és a Compose-fájl `image` sorát össze kell hangolni
a Docker Hub céljával.

## Fejlesztés

A projekthez Node.js 20 vagy újabb verzió szükséges. A szerver Fastify és SQLite,
a webfelület React és Vite alapú; a forráskód TypeScriptben készült.

```bash
npm ci
DATA_DIR=./data npm run dev
```

A fejlesztői webfelület címe: `http://localhost:5173`, a szerver portja `9898`.

Ellenőrzés és produkciós build:

```bash
npm run typecheck
npm run build
```

A lefordított alkalmazás indítása: `DATA_DIR=./data npm start`.

## Licenc

[MIT](LICENSE)
