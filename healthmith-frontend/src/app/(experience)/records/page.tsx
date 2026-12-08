export const dynamic = "force-dynamic";
import { CycleRecordDetail, CycleRecordList } from "@/components/cycle/screens";

export default async function Page({ searchParams }: { searchParams: Promise<{ cycleId?: string }> }) {
  const { cycleId } = await searchParams;
  if (cycleId) return <CycleRecordDetail key={cycleId} id={cycleId} />;
  return <section className="hm-cycle hm-records">
    <header className="hm-page-head"><h1>운동 기록</h1></header>
    <CycleRecordList />
  </section>;
}
