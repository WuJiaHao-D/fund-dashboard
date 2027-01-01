import { useEffect } from "react";
import MarginOverview from "@/components/MarginOverview";

export default function MarginPage() {
  useEffect(() => {
    document.title = "担保比例 · Fund Watch";
  }, []);
  return <MarginOverview />;
}
