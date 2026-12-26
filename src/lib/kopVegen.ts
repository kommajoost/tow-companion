// Vegen over de kop van een open lijst (Joost 26-12-2026: "zoals Chrome dat je over de header swipet om naar
// volgende of vorige te gaan"). Opzij = vorige of volgende lijst, omlaag = terug naar het overzicht, net als
// de werkbalk van Chrome. Alleen op de kop: de roster eronder scrolt verticaal en de schermrand is van het
// terug-gebaar van de telefoon, dus daar mag dit niet meedoen. Omhoog kan niet: de kop zit al bovenaan.
import { useRef, useState } from 'react';
import type React from 'react';

/** Waar deze lijst staat in de volgorde van het overzicht, en hoe je naar de buren gaat. */
export interface LijstWissel {
  /** 1-gebaseerd. */
  positie: number;
  totaal: number;
  /** null = er is geen vorige/volgende (begin of eind van de rij). */
  vorige: (() => void) | null;
  volgende: (() => void) | null;
  /** Hoe DEZE lijst in beeld kwam: 1 = via "volgende" (schuift van rechts binnen), -1 = via "vorige". */
  binnen?: 1 | -1 | 0;
}

/** Vanaf hier telt een veeg. Ruim boven een onvaste tik, ruim onder een halve schermbreedte. */
const DREMPEL = 56;
/** Zoveel moet de vinger bewegen voor we kiezen tussen opzij en omlaag. */
const SPELING = 10;

export interface KopVegen {
  /** Hoe ver het scherm nu meebeweegt met de vinger, in px (0 = in rust). Nooit allebei tegelijk. */
  dx: number;
  dy: number;
  /** Op het element zetten waar je over veegt. Leeg als er niets te vegen valt. */
  kop: React.HTMLAttributes<HTMLElement>;
}

export function useKopVegen(wissel: LijstWissel | undefined, omlaag?: () => void): KopVegen {
  const [d, setD] = useState({ dx: 0, dy: 0 });
  const start = useRef<{ x: number; y: number; as: 'h' | 'v' | null } | null>(null);
  const laatste = useRef({ x: 0, y: 0 });
  const geveegdOp = useRef(0);
  const opzij = wissel && wissel.totaal > 1 ? wissel : null;
  if (!opzij && !omlaag) return { dx: 0, dy: 0, kop: {} };

  const klaar = () => { start.current = null; laatste.current = { x: 0, y: 0 }; setD({ dx: 0, dy: 0 }); };
  return {
    ...d,
    kop: {
      onTouchStart: (e) => {
        if (e.touches.length !== 1) { klaar(); return; }
        start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, as: null };
      },
      onTouchMove: (e) => {
        const s = start.current;
        if (!s || e.touches.length !== 1) return;
        const x = e.touches[0].clientX - s.x;
        const y = e.touches[0].clientY - s.y;
        if (!s.as && Math.max(Math.abs(x), Math.abs(y)) > SPELING) s.as = Math.abs(x) > Math.abs(y) * 1.2 ? 'h' : 'v';
        laatste.current = { x, y };
        if (s.as === 'h' && opzij) {
          // Aan het eind van de rij geeft de kop nog een klein beetje mee: je voelt dat er niets meer komt.
          setD({ dx: (x < 0 ? opzij.volgende : opzij.vorige) ? x : x * 0.18, dy: 0 });
        } else if (s.as === 'v' && omlaag) {
          setD({ dx: 0, dy: Math.max(0, y) * 0.6 });
        }
      },
      onTouchEnd: () => {
        const s = start.current;
        const { x, y } = laatste.current;
        klaar();
        if (!s?.as) return;
        // Ook een veeg die net te kort was mag de tik eronder (lijstinstellingen) niet afvuren.
        geveegdOp.current = Date.now();
        if (s.as === 'h' && opzij && Math.abs(x) >= DREMPEL) (x < 0 ? opzij.volgende : opzij.vorige)?.();
        else if (s.as === 'v' && omlaag && y >= DREMPEL) omlaag();
      },
      onTouchCancel: klaar,
      onClickCapture: (e) => {
        if (Date.now() - geveegdOp.current < 450) { e.stopPropagation(); e.preventDefault(); }
      },
    },
  };
}
