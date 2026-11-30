export const dynamic = "force-dynamic";
import { CycleRecordList } from "@/components/cycle/screens";
import { ConnectedRecordsView } from "./connected-records";

export default function Page() {
  return <section className="hm-cycle hm-records">
    <header className="hm-page-head"><p className="hm-eyebrow">기록</p><h1>쌓여 가는 운동 기록.</h1></header>
    <CycleRecordList />
    <details className="hm-legacy-records">
      <summary>이전 버전 기록</summary>
      <div className="hm-legacy-records-body"><ConnectedRecordsView embedded /></div>
    </details>
  </section>;
}
