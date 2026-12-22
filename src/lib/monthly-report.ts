export type MonthlySummary = {
  currency: string; paidOrders: number; refundedOrders: number;
  estimatedPaidDates: number; unknownPaidDates: number; unallocatedRefunds: number;
  merchandiseGrossMinor: number; merchandiseNetMinor: number;
  shippingCollectedMinor: number; shippingRefundedMinor: number; refundMinor: number;
};
export type BahtTotals = {
  merchandiseGrossTHB: number; merchandiseNetTHB: number;
  shippingCollectedTHB: number; shippingRefundedTHB: number; refundTHB: number;
};
// Repair bills paid by link. Kept apart from product sales on purpose.
export type RepairSummary = { currency: string; paidBills: number; refundedBills: number; needsReview: number; grossMinor: number; refundMinor: number; netMinor: number };
export type RepairTotals = { grossTHB: number; refundTHB: number; netTHB: number };
export type RepairIncome = { summary: RepairSummary[]; bahtSummary: Omit<BahtSummary, 'totals'> & { totals: RepairTotals | null } };
export type BahtSummary = {
  status: 'available' | 'stale' | 'unavailable';
  rates: { usdThb: number; jpyThb: number; date: string; source: 'Frankfurter' } | null;
  totals: BahtTotals | null;
};
