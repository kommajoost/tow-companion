// Vegen over de kop van een lijst = naar de vorige of volgende lijst (Joost 26-12-2026: "zoals Chrome dat je
// over de header swipet om naar volgende of vorige te gaan"). Alleen op de kop: de roster eronder scrolt
// verticaal en de schermrand is van het terug-gebaar van de telefoon, dus daar mag dit niet meedoen.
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

/** Vanaf hier telt een veeg als "wissel". Ruim boven een onvaste tik, ruim onder een halve schermbreedte. */
const DREMPEL = 56;
/** Zoveel moet de vinger bewegen voor we kiezen tussen horizontaal (vegen) en verticaal (scrollen). */
const SPELING = 10;

export interface KopVegen {
  /** Hoe ver de kop nu meebeweegt met de vinger, in px (0 = in rust). */
  dx: number;
  /** Op het element zetten waar je over veegt. Leeg als er niets te wisselen valt. */
  kop: React.HTMLAttributes<HTMLElement>;
}

export function useKopVegen(wissel: LijstWissel | undefined): KopVegen {
  const [dx, setDx] = useState(0);
  const start = useRef<{ x: number; y: number; as: 'h' | 'v' | null } | null>(null);
  const laatsteDx = useRef(0);
  const geveegdOp = useRef(0);
  if (!wissel || wissel.totaal < 2) return { dx: 0, kop: {} };

  const klaar = () => { start.current = null; laatsteDx.current = 0; setDx(0); };
  return {
    dx,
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
        if (s.as !== 'h') return;
        // Aan het eind van de rij geeft de kop nog een klein beetje mee: je voelt dat er niets meer komt.
        const kan = x < 0 ? wissel.volgende : wissel.vorige;
        laatsteDx.current = x;
        setDx(kan ? x : x * 0.18);
      },
      onTouchEnd: () => {
        const s = start.current;
        const x = laatsteDx.current;
        klaar();
        if (s?.as !== 'h') return;
        // Ook een veeg die net te kort was mag de tik eronder (lijstinstellingen) niet afvuren.
        geveegdOp.current = Date.now();
        if (Math.abs(x) < DREMPEL) return;
        (x < 0 ? wissel.volgende : wissel.vorige)?.();
      },
      onTouchCancel: klaar,
      onClickCapture: (e) => {
        if (Date.now() - geveegdOp.current < 450) { e.stopPropagation(); e.preventDefault(); }
      },
    },
  };
}
