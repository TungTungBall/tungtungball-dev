import { CycleWorkout } from "@/components/cycle/screens";
import { redirect } from "next/navigation";
export default async function Page({searchParams}:{searchParams:Promise<{cycleId?:string}>}){const p=await searchParams;if(p.cycleId)return <CycleWorkout id={p.cycleId}/>;redirect("/");}
