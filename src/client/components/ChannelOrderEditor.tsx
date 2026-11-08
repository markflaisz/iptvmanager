import { useEffect, useState } from 'react';
import { GripVertical, Save, Wand2 } from 'lucide-react';
import type { SelectedChannel } from '../../shared/types';

export const PROVIDER_ORDER = {
  one: [
  'M1','M2','Duna','M4 Sport','Duna World / M4 Sport+','M5','Promo csatorna','Hangulat','TV4','RTL','TV2','Viasat 3','Viasat 6','SUPERTV2','MOZIVERZUM','RTL Kettő','FILM+','MOZI+','Moziklub','COOL TV','Sorozat+','RTL Gold','AXN','AXN Crime','Viasat 2','JOCKYTV','IZAURA','PRIME','Story4','Film Mánia','Film Café','RTL Három','AMC','TV2 COMEDY','FILMBOX+ one','ATV Extra','Sorozatklub','Max4','Galaxy4','Viasat Epic Drama','Film4','Canal+ Action','ATV','Hír TV','Euronews','SPÍLER1','Sport1','SPÍLER2','Sport2','Eurosport1','Eurosport2','Fishing & Hunting','Arena4','Match4','Spektrum','BBC Earth','National Geographic','Nat Geo Wild','Discovery Channel','Animal Planet','HGTV','RTL Otthon','TLC','ID','History','Ozone TV','Fashion TV','Viasat Explore','Viasat History','Viasat Nature','Travel Channel','Life TV','TV Paprika','Spektrum Home','TV2 SÉF','Food Network','FEM3','DaVinci','Disney','Duck TV','Nickelodeon','Nick Jr','Minimax','Cartoonito','Cartoon Network','JimJam','Baby TV','TV2 KIDS','Nicktoons','Kölyökklub','Mezzo','Muzsika TV','ZENEBUTIK','MTV European','Sláger TV','DIKH TV','CNN','BBC World News','English Club','Aljazeera English','TV5','TVE','ZDF','Sat1','ORF2','Rai Uno','CCTV4','Pax','EWTN (Bonum)','Heti TV','Info csatorna','HBO','HBO 2','HBO 3',
  ],
  upc: [
    'M1 HD','M1','M2 HD','M2','M4 HD','M4','M5 HD','M5','Duna HD','Duna','Duna World','TV2 Comedy','Comedy Central','Comedy Central Family','Paramount Network','RTL','TV2','Direct One','RTL KETTŐ','RTL HÁROM','SOROZAT+','Super TV2','Prime','Cool','TV4','STORY4','Viasat3','Viasat6','Mozi+','ATV','Life TV','Sláger TV','Muzsika TV','CBS Reality','Spektrum Home','Spektrum','TV Paprika','ATV Spirit','HírTV','Epic Drama HD','FilmBox','Jocky TV','RTL Gold','Moziverzum','Film4','AXN','Viasat Film','Viasat2','AMC','Film Café','Film Mánia','Film+','BBC Earth','Ozone TV','CGTN Documentary','Viasat Explore HD','National Geographic','Nat Geo Wild','Travel XP HD','Viasat History','History','Viasat Nature','DIKH TV','TV2 Séf','Izaura TV','Fem3','Sport1','Sport2','Spíler1','Spíler2','Match4','Arena4','Extreme Sports','Auto Motor Sport','Fishing & Hunting','Galaxy4','Disney Channel','JimJam','Nickelodeon','Minimax','ducktv','Cartoon Network','Cartoonito','TeenNick','Nick Jr','TV2 Kids','NickToons','Direct One HD','RTL HD','TV2 HD','BBC Earth HD','Love Nature HD','History HD','Nat Geo HD','Nat Geo Wild HD','RTL HÁROM HD','Match4 HD','Arena 4 HD','Sport1 HD','RTL KETTŐ HD','Film+ HD','Zenebutik','MTV Europe','NickMusic','MTV 90s','MTV Hits','Club MTV','MTV 00s','MTV 80s','1 music channel','Mezzo','Stingray CMusic','Stingray iConcerts','Fashion TV','CNN','Sky News','CNBC','Bloomberg','Al Jazeera','CGTN','Blue Hustler','Speranta','FilmBox Extra HD','FilmBox Premium','FilmBox Stars','FilmBox Family','FightBox','DocuBox','HBO','HBO2','HBO3','HBO HD','Cinemax','Cinemax 2','Vixen HD','Hustler','Private','Eroxxx',
  ],
  telekom: [
    'M1','M2','Duna','M4 Sport','Duna World / M4 Sport+','M5','Bónusz','TV2','RTL','VIASAT3','ATV','Hír TV','Sport1','Film+','Ozone TV','Life TV','CNN International','PRIME','RTL KETTŐ','Super TV2','STORY4','Mozi+','Film Café','TV4','VIASAT6','RTL HÁROM','Spektrum Home','Muzsika TV','Da Vinci','Euronews','Sláger TV','Kanapé TV','Filmajánló','Magyar Mozi TV','D1 TV','Jazz TV','Telekom Good Game','MTV','EWTN','Sport2','AXN','AMC','COOL','Spektrum','National Geographic Channel','Travel Channel','Discovery Channel','TV Paprika','Nicktoons','Minimax','JimJam','Nickelodeon','Disney Channel','Animal Planet','Eurosport 1','BBC Earth','National Geographic Wild','HISTORY','Heti TV','ID','Izaura TV','FILM4','GALAXY4','Apostol TV','Fit HD','TLC HD','TV2 Comedy','Spíler1 TV','TV2 Séf','Spíler2 TV','ATV Extra','Viasat History HD','Viasat Explore','Viasat Nature','NESHAMA TV','Pax TV','Stingray Classica','Eurosport 2','Cartoonito HD','Cartoon Network','Nick Jr.','Dikh TV HD','English Club HD','TV2 Klub','Zenebutik','TV2 Kids','Film Mánia','EPIC Dráma','Viasat 2','Viasat Film HD','Sorozat+','RTL GOLD','Fishing and Hunting','FilmBox HD','FilmBox Stars','FilmBox Family HD','FilmBox Extra HD','Jocky TV','Moziverzum','Euronews HD','Arena4','HGTV','Match4','MAX4','Moziklub','Sorozatklub','Kölyökklub','RTL OTTHON','Food Network','Travelxp HD','1+1','SAT.1','ZDF','RTL DE','ORF1','CCTV4','Mediaset Italia','TVE','TV5 Monde','KIKA','Hustler TV','VIVID','Private TV','Dorcel XXX HD','Penthouse Gold HD','MR1','MR2','MR3',
  ],
} as const;

function normalized(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/\s*\((?:hungary|magyarorszag)\)\s*/g, ' ')
    .replace(/\b(hd|uhd|fhd|sd|4k)\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

function providerRank(channel: SelectedChannel, provider: keyof typeof PROVIDER_ORDER): number {
  const name = normalized(channel.customName || channel.name).replace(/[^a-z0-9]/g, '');
  const index = PROVIDER_ORDER[provider].findIndex(
    (item) => name === normalized(item).replace(/[^a-z0-9]/g, ''),
  );
  return index < 0 ? PROVIDER_ORDER[provider].length : index;
}

export default function ChannelOrderEditor({
  channels,
  onSave,
}: {
  channels: SelectedChannel[];
  onSave: (ids: number[]) => Promise<void>;
}) {
  const [items, setItems] = useState(channels);
  const [draggedId, setDraggedId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [selectedProfile, setSelectedProfile] = useState<keyof typeof PROVIDER_ORDER | 'alphabetical' | null>(null);

  useEffect(() => {
    setItems(channels);
  }, [channels]);

  const move = (targetId: number) => {
    if (draggedId === null || draggedId === targetId) return;
    setItems((current) => {
      const from = current.findIndex((item) => item.id === draggedId);
      const to = current.findIndex((item) => item.id === targetId);
      if (from < 0 || to < 0) return current;
      const next = [...current];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
  };

  const save = async () => {
    setSaving(true);
    try {
      await onSave(items.map((item) => item.id));
    } finally {
      setSaving(false);
    }
  };

  const applyProviderOrder = (provider: keyof typeof PROVIDER_ORDER) => {
    setSelectedProfile(provider);
    setItems([...items].sort((a, b) => providerRank(a, provider) - providerRank(b, provider) || a.name.localeCompare(b.name, 'hu')));
  };

  const applyAlphabeticalOrder = () => {
    setSelectedProfile('alphabetical');
    setItems([...items].sort((a, b) => (a.customName || a.name).localeCompare(b.customName || b.name, 'hu')));
  };

  const matchedCount = selectedProfile && selectedProfile !== 'alphabetical'
    ? items.filter((channel) => providerRank(channel, selectedProfile) < PROVIDER_ORDER[selectedProfile].length).length
    : null;
  const profileName = selectedProfile === 'one' ? 'One' : selectedProfile === 'upc' ? 'Direct One' : selectedProfile === 'telekom' ? 'Telekom (THome)' : 'ABC';

  return (
    <div className="order-editor">
      <div className="row wrap">
        <button onClick={() => applyProviderOrder('one')} disabled={saving}>
          <Wand2 size={15} /> One sorrend
        </button>
        <button onClick={() => applyProviderOrder('upc')} disabled={saving}>
          <Wand2 size={15} /> Direct One sorrend
        </button>
        <button onClick={() => applyProviderOrder('telekom')} disabled={saving}>
          <Wand2 size={15} /> Telekom (THome) sorrend
        </button>
        <button onClick={applyAlphabeticalOrder} disabled={saving}>
          <Wand2 size={15} /> ABC sorrend
        </button>
        <button className="btn-primary" onClick={() => void save()} disabled={saving}>
          <Save size={15} /> {saving ? 'Mentés…' : 'Sorrend mentése'}
        </button>
      </div>
      <p className="hint">A csatornák nevét húzd a kívánt helyre, majd mentsd el a sorrendet.</p>
      {selectedProfile && (
        <p className="hint">
          {profileName} profil: {channels.length} elérhető csatornából {matchedCount ?? channels.length} csatorna szerepel a szolgáltatói sorrendben.
          {matchedCount !== null && ' A szolgáltató által nem kínált csatornák a lista végére kerülnek.'}
        </p>
      )}
      <div className="order-list">
        {items.map((channel) => (
          <div
            className="order-item"
            key={channel.id}
            draggable
            onDragStart={() => setDraggedId(channel.id)}
            onDragOver={(event) => event.preventDefault()}
            onDrop={() => { move(channel.id); setDraggedId(null); }}
            onDragEnd={() => setDraggedId(null)}
          >
            <GripVertical size={17} />
            <span>{channel.customName || channel.name}</span>
          </div>
        ))}
        {items.length === 0 && <p className="hint">Nincs aktív csatorna.</p>}
      </div>
    </div>
  );
}
