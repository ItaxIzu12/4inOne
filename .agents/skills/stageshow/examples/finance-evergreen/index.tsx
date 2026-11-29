import { Phone, Stage } from '../../kit'
import { ArrowDownLeft, ArrowRight, ArrowUpRight, Briefcase, CalendarDays, ChevronLeft, Croissant, EyeOff, House, Plus, RotateCcw, ShoppingCart, Sofa, Tv, Wallet, Zap, Plane, type LucideIcon } from 'lucide-react'

// Lumiknot zeichnet seine Symbole selbst (app-icon: 24er-Raster, Linie 1,8, runde Enden) — Lucide hat dieselbe
// Konstruktion; eine Familie, eine Linienstärke.
const ICONS: Record<string, LucideIcon> = {
  'shopping-cart': ShoppingCart, croissant: Croissant, briefcase: Briefcase, 'eye-off': EyeOff, 'arrow-down-left': ArrowDownLeft,
  'arrow-up-right': ArrowUpRight, 'arrow-right': ArrowRight, house: House, wallet: Wallet, sofa: Sofa, 'calendar-days': CalendarDays,
  calendar: CalendarDays, plus: Plus, 'chevron-left': ChevronLeft, 'rotate-ccw': RotateCcw, tv: Tv, zap: Zap, plane: Plane,
}
function Icon({ name, size = 16, stroke = 1.8 }: { name: string; size?: number; stroke?: number; filled?: boolean }) {
  const Glyph = ICONS[name]
  return <Glyph size={size} strokeWidth={stroke} absoluteStrokeWidth aria-hidden />
}
import './evergreen.css'

// Lumiknot Finanzen, Richtung „Evergreen“ (Vorschlag, nicht umgesetzt): zwei iPhone-Ansichten im Dunkelmodus.
// Links die Übersicht: „Noch verfügbar“ als einzige große Zahl auf einer flachen Mint-Fläche, darunter
// Einnahmen/Ausgaben und die letzten Transaktionen. Rechts „Transaktion erfassen“: Betrag, Art, Felder, Speichern.
// Farben aus der Referenz gemessen, ohne Verlauf, Glas oder Leuchten. Echte Wörter nur, wo es um Geld geht.

const TX = [
  { icon: 'shopping-cart', title: 'REWE', meta: 'Lebensmittel · Heute', amount: '−28,30', neg: true },
  { icon: 'croissant', title: 'Bäckerei', meta: 'Lebensmittel · Heute', amount: '−6,50', neg: true },
  { icon: 'briefcase', title: 'Gehalt', meta: 'Einnahme · 27. Nov.', amount: '+3.420,00', neg: false },
  { icon: 'tv', title: 'Netflix', meta: 'Freizeit · 27. Nov.', amount: '−12,99', neg: true },
  { icon: 'zap', title: 'Stadtwerke', meta: 'Wohnen · 25. Nov.', amount: '−67,40', neg: true },
] as const

function Overview() {
  return (
    <div className="eg-screen">
      <div className="eg-top">
        <div className="eg-title">Finanzen</div>
        <div className="eg-tools">
          <span className="eg-pill"><Icon name="calendar" size={14} filled />November</span>
          <span className="eg-round" aria-label="Beträge ausblenden"><Icon name="eye-off" size={16} /></span>
        </div>
      </div>
      <div className="eg-tabs">
        <span data-on>Übersicht</span><span>Transaktionen</span><span>Verträge</span><span>Budgets</span>
      </div>

      <section className="eg-hero">
        <div className="eg-hero__label">Noch verfügbar im November</div>
        <div className="eg-hero__value">662,30 €</div>
        <div className="eg-hero__sub">etwa 331 € pro Tag · 22 % von 3.000 €</div>
        <div className="eg-chips">
          <div className="eg-chip"><span className="eg-chip__icon"><Icon name="arrow-down-left" size={14} /></span><span><small>Einnahmen</small><b>3.420 €</b></span></div>
          <div className="eg-chip"><span className="eg-chip__icon eg-chip__icon--out"><Icon name="arrow-up-right" size={14} /></span><span><small>Ausgaben</small><b>1.272,71 €</b></span></div>
        </div>
      </section>

      <div className="eg-section">
        <span>Letzte Transaktionen</span><span className="eg-link">Alle <Icon name="arrow-right" size={14} /></span>
      </div>
      <div className="eg-list">
        {TX.map((t) => (
          <div key={t.title} className="eg-row">
            <span className="eg-tile"><Icon name={t.icon} size={18} /></span>
            <span className="eg-row__text"><b>{t.title}</b><small>{t.meta}</small></span>
            <span className={t.neg ? 'eg-amount eg-amount--neg' : 'eg-amount eg-amount--pos'}>{t.amount} €</span>
          </div>
        ))}
      </div>

      <div className="eg-nav">
        <span><Icon name="house" size={20} /></span>
        <span data-on><Icon name="wallet" size={20} /></span>
        <span><Icon name="sofa" size={20} /></span>
        <span><Icon name="calendar-days" size={20} /></span>
        <span className="eg-fab" aria-label="Transaktion erfassen"><Icon name="plus" size={22} stroke={2} /></span>
      </div>
    </div>
  )
}

function Capture() {
  return (
    <div className="eg-screen">
      <div className="eg-top eg-top--sheet">
        <span className="eg-round"><Icon name="chevron-left" size={18} /></span>
        <div className="eg-title eg-title--small">Transaktion erfassen</div>
        <span className="eg-spacer" />
      </div>
      <section className="eg-amountcard">
        <div className="eg-amountcard__label">Betrag</div>
        <div className="eg-amountcard__value"><span className="eg-digits">28,30<span className="eg-cur">€</span></span></div>
        <div className="eg-seg">
          <span data-on>Ausgabe</span>
          <span>Einnahme</span>
          <span>Erstattung</span>
        </div>
      </section>
      <div className="eg-field"><small>Beschreibung</small><b>REWE Wocheneinkauf</b></div>
      <div className="eg-field"><small>Datum</small><b>Heute, 29. Nov. 2026</b></div>
      <div className="eg-group">
        <small>Kategorie</small>
        <div className="eg-cats"><span data-on>Lebensmittel</span><span>Haushalt</span><span>Freizeit</span><span>Mobilität</span></div>
      </div>
      <div className="eg-field eg-field--row">
        <span className="eg-tile eg-tile--sm"><Icon name="plane" size={16} /></span>
        <span><small>Gehört zu</small><b>Lissabon · Reise</b></span>
      </div>
      <div className="eg-save">Speichern</div>
    </div>
  )
}

export default function FinanceEvergreen() {
  return (
    <Stage width={940} height={700} compact={{ below: 700, width: 358, height: 620 }} className="eg-section-stage">
      {(_s, _rect, layout) => {
        const compact = layout === 'compact'
        return (
        <>
          <Phone width={compact ? 310 : 330} frame="pro" dark wallpaper="#0B180D" className="eg-phone eg-phone--a">
            <Overview />
          </Phone>
          {!compact && (
            <Phone width={300} frame="pro" dark wallpaper="#0B180D" className="eg-phone eg-phone--b">
              <Capture />
            </Phone>
          )}
        </>
        )
      }}
    </Stage>
  )
}
