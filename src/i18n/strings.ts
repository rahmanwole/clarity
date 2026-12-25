import { DisplayCurrency, LanguageCode } from '../types/finance';

export const STRINGS: Record<
  LanguageCode,
  {
    tabs: { feed: string; flow: string; wallets: string; update: string };
    feedTitle: string;
    flowTitle: string;
    walletsTitle: string;
    updateTitle: string;
    netWorth: string;
    bankCash: string;
    cryptoValue: string;
    tapToReveal: string;
    hideDetails: string;
    compassTitle: string;
    waypointsTitle: string;
    refreshWallets: string;
    addWallet: string;
    importStatement: string;
    quickEntry: string;
    accessibility: string;
    noStatementsYet: string;
    monthlyIn: string;
    monthlyOut: string;
    projected30d: string;
    runway: string;
  }
> = {
  en: {
    tabs: { feed: 'Feed', flow: 'Flow', wallets: 'Wallets', update: 'Update' },
    feedTitle: 'Clarity',
    flowTitle: 'Flow',
    walletsTitle: 'Wallets',
    updateTitle: 'Update',
    netWorth: 'Total snapshot',
    bankCash: 'Bank',
    cryptoValue: 'Crypto',
    tapToReveal: 'See breakdown',
    hideDetails: 'Hide details',
    compassTitle: 'Compass',
    waypointsTitle: 'Waypoints',
    refreshWallets: 'Refresh on-chain',
    addWallet: 'Add Solana wallet',
    importStatement: 'Import bank data',
    quickEntry: 'Log transaction',
    accessibility: 'Comfort & Accessibility',
    noStatementsYet: 'Import your bank statements (CSV, JSON, or PDF) to get started.',
    monthlyIn: 'In (30d)',
    monthlyOut: 'Out (30d)',
    projected30d: '30-day forecast',
    runway: 'Runway',
  },
  pcm: {
    tabs: { feed: 'Gist', flow: 'Flow', wallets: 'Wallet', update: 'Update' },
    feedTitle: 'Clarity',
    flowTitle: 'Money Flow',
    walletsTitle: 'Your Wallets',
    updateTitle: 'Update Data',
    netWorth: 'Everything wey you get',
    bankCash: 'Bank',
    cryptoValue: 'Crypto',
    tapToReveal: 'See full gist',
    hideDetails: 'Close am',
    compassTitle: 'Compass',
    waypointsTitle: 'Targets',
    refreshWallets: 'Check chain now',
    addWallet: 'Add Solana wallet',
    importStatement: 'Upload bank statement',
    quickEntry: 'Add quick record',
    accessibility: 'Eye & Comfort Settings',
    noStatementsYet: 'Upload your bank statement (CSV, JSON, or PDF) to start.',
    monthlyIn: 'Enter (30d)',
    monthlyOut: 'Comot (30d)',
    projected30d: 'Next 30 days',
    runway: 'How long e fit last',
  },
  fr: {
    tabs: { feed: 'Fil', flow: 'Flux', wallets: 'Portefeuilles', update: 'Données' },
    feedTitle: 'Clarity',
    flowTitle: 'Flux',
    walletsTitle: 'Portefeuilles',
    updateTitle: 'Mettre à jour',
    netWorth: 'Vue globale',
    bankCash: 'Banque',
    cryptoValue: 'Crypto',
    tapToReveal: 'Voir le détail',
    hideDetails: 'Masquer',
    compassTitle: 'Boussole',
    waypointsTitle: 'Jalons',
    refreshWallets: 'Actualiser',
    addWallet: 'Ajouter un portefeuille',
    importStatement: 'Importer un relevé',
    quickEntry: 'Ajouter une opération',
    accessibility: 'Confort & Accessibilité',
    noStatementsYet: 'Importez vos relevés bancaires (CSV, JSON ou PDF) pour commencer.',
    monthlyIn: 'Entrées (30j)',
    monthlyOut: 'Sorties (30j)',
    projected30d: 'Prévision 30j',
    runway: 'Autonomie',
  },
  es: {
    tabs: { feed: 'Inicio', flow: 'Flujo', wallets: 'Carteras', update: 'Datos' },
    feedTitle: 'Clarity',
    flowTitle: 'Flujo',
    walletsTitle: 'Carteras',
    updateTitle: 'Actualizar',
    netWorth: 'Resumen total',
    bankCash: 'Banco',
    cryptoValue: 'Cripto',
    tapToReveal: 'Ver detalle',
    hideDetails: 'Ocultar',
    compassTitle: 'Brújula',
    waypointsTitle: 'Metas',
    refreshWallets: 'Actualizar',
    addWallet: 'Añadir cartera Solana',
    importStatement: 'Importar extracto',
    quickEntry: 'Registrar movimiento',
    accessibility: 'Comodidad y Accesibilidad',
    noStatementsYet: 'Importa tus extractos bancarios (CSV, JSON o PDF) para empezar.',
    monthlyIn: 'Ingresos (30d)',
    monthlyOut: 'Gastos (30d)',
    projected30d: 'Pronóstico 30d',
    runway: 'Margen',
  },
};

const CURRENCY_META: Record<DisplayCurrency, { symbol: string; perUsd: number }> = {
  NGN: { symbol: '₦', perUsd: 1580 },
  USD: { symbol: '$', perUsd: 1 },
  GBP: { symbol: '£', perUsd: 0.79 },
  EUR: { symbol: '€', perUsd: 0.92 },
};

export function formatMoneyFromNgn(
  amountNgn: number,
  displayCurrency: DisplayCurrency,
  ngnPerUsd = 1580,
  compact = false
): string {
  const usd = amountNgn / ngnPerUsd;
  const converted =
    displayCurrency === 'NGN'
      ? amountNgn
      : usd * CURRENCY_META[displayCurrency].perUsd;

  const sym = CURRENCY_META[displayCurrency].symbol;
  const sign = converted < 0 ? '-' : '';
  const abs = Math.abs(converted);

  if (compact) {
    if (abs >= 1_000_000) return `${sign}${sym}${(abs / 1_000_000).toFixed(2)}M`;
    if (abs >= 10_000) return `${sign}${sym}${(abs / 1_000).toFixed(1)}k`;
  }

  const decimals = displayCurrency === 'NGN' && abs >= 100 ? 0 : 2;
  return `${sign}${sym}${abs.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatUsd(amountUsd: number): string {
  return `$${amountUsd.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}
