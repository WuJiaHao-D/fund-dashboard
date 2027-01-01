export type PurchaseInput = {
  symbol: string;
  amount: string;
  initialGain?: string;
  existing?: boolean;
};

export type Purchase = {
  symbol: string;
  name: string;
  amount: number;
  initialGain: number;
  openingValue: number;
} & (
  | {
    status: "pending";
    purchaseDate: string;
    afterCutoff: boolean;
    navDate: null;
    costPrice: null;
    quantity: null;
  }
  | {
    status: "confirmed";
    purchaseDate: null;
    afterCutoff: null;
    navDate: string;
    costPrice: number;
    quantity: number;
    previousPrice: number | null;
    changePercent: number | null;
  }
);
