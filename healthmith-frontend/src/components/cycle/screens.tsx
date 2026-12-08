"use client";
import Link from "next/link";
import {useCallback,useEffect,useRef,useState,type ReactNode} from "react";
import {useRouter} from "next/navigation";
import {ChevronRight} from "lucide-react";
import {cycleCall} from "./actions";
import {type Plan,type Request,type Session,type Profile,type KeywordPreview,keywordLabels} from "./contract";
import {GrowthRadar,type RadarState} from "./growth-radar";
import {loadDetailedSurvey} from "@/app/survey/detailed-actions";
import {signOut} from "@/app/auth/actions";
import {type IntakeDetail,fromIntakeAnswers} from "@/lib/healthmith/intake-contract";
import {PoseCamera} from "@/components/healthmith/pose-camera";
import {InputOptions} from "@/components/healthmith/input-options";
import {Gem} from "@/components/healthmith/gem";
import {GemTrail} from "@/components/healthmith/gem-trail";
import {focusCueFor} from "@/lib/healthmith/focus-cues";

import {ruleFor,cameraGuide} from "./camera-rules";
import {isFrontalMethod} from "@/lib/healthmith/frontal-exercises";

const noRepetition=()=>{};
const isSquat=(plan?:Plan)=>plan?.family==="squat";
const CONDITIONS=[["recommended","추천대로"],["light","가볍게"],["normal","보통"],["hard","강하게"]] as const;
const FOCUSES=[["recommended","추천대로"],["arms","팔 · 푸시업"],["legs","다리 · 스쿼트"],["core","코어 · 옆구리 굽히기"],["shoulder","어깨 · 양팔 올리기"],["chest","가슴 · 가슴 모으기"],["neck","목 · 고개 기울이기"]] as const;

function FocusNote({exerciseId}:{exerciseId:string}){
  const cue=focusCueFor(exerciseId);
  if(!cue)return null;
  return <div className="hm-cue" role="note" aria-label="이 감각에 집중해요">
    <p className="hm-cue-title">이 감각에 집중해요</p>
    <dl><dt>내려갈 때</dt><dd>{cue.down}</dd><dt>올라올 때</dt><dd>{cue.up}</dd></dl>
  </div>;
}

function useCommand(){
  const [busy,setBusy]=useState(false),[message,setMessage]=useState<string|null>(null),[uncertain,setUncertain]=useState(false),[code,setCode]=useState<string|null>(null);
  const flight=useRef(false),pending=useRef<{op:string;id:string|null;body:unknown;key:string}|null>(null);
  const execute=useCallback(async(op:string,id:string|null,body:unknown)=>{
    if(flight.current)return null;
    const attempt=pending.current??{op,id,body,key:crypto.randomUUID()};
    if(pending.current&&(attempt.op!==op||attempt.id!==id)){setMessage("먼저 이전 요청의 결과를 다시 확인해 주세요.");return null;}
    pending.current=attempt;flight.current=true;setBusy(true);
    try{const result=await cycleCall(attempt.op,attempt.id,attempt.body,attempt.key);
      if(result.ok){pending.current=null;setUncertain(false);setMessage(null);setCode(null);return result.data;}
      setMessage(result.message);setCode(result.code);setUncertain(result.uncertain);if(!result.uncertain)pending.current=null;return null;
    }finally{flight.current=false;setBusy(false);}
  },[]);
  const retry=()=>pending.current?execute(pending.current.op,pending.current.id,pending.current.body):Promise.resolve(null);
  return {busy,message,uncertain,code,execute,retry};
}

/* ── 공통 조각 ─────────────────────────────────────────── */

/** 오류 문장만 보여 준다. 로그인 문제는 LoginGate가 따로 맡는다. */
function ErrorNote({message}:{message:string|null}){return message?<p role="alert" className="hm-error">{message}</p>:null;}

function PageHead({title,description}:{title:string;description?:string}){
  return <header className="hm-page-head"><h1>{title}</h1>{description&&<p className="hm-description">{description}</p>}</header>;
}

function Panel({title,action,children,tone}:{title?:string;action?:ReactNode;children:ReactNode;tone?:"accent"}){
  return <section className={`hm-panel ${tone==="accent"?"is-accent":""}`}>
    {(title||action)&&<div className="hm-panel-head">{title&&<h2>{title}</h2>}{action}</div>}
    {children}
  </section>;
}

/** 로그인이 필요할 때 오류 문장 대신 보여 주는 안내. 로그인 후 지금 화면으로 돌아온다. */
function LoginGate({next,title="로그인이 필요해요",description="운동 조건과 기록이 Google 계정에 저장돼요."}:{next:string;title?:string;description?:string}){
  return <Panel tone="accent"><h2>{title}</h2><p>{description}</p><Link className="hm-action" href={`/login?next=${encodeURIComponent(next)}`}>Google로 로그인</Link></Panel>;
}

function ConditionSummary({survey}:{survey:IntakeDetail}){
  const input=fromIntakeAnswers(survey.answers);
  if(!input)return null;
  const limits=Object.entries(input.limitations).map(([part,detail])=>`${part}(${detail?.severity})`).join(", ");
  return <dl className="hm-summary">
    <div><dt>목표</dt><dd>{input.goal}</dd></div>
    <div><dt>경험</dt><dd>{input.experience}</dd></div>
    <div><dt>일정</dt><dd>주 {input.days}회 · 최대 {input.minutes}분</dd></div>
    <div><dt>제한 부위</dt><dd>{limits||"없음"}</dd></div>
  </dl>;
}

function RecordRow({session}:{session:Session}){
  const total=session.counts.reduce((a,b)=>a+b,0);
  const reached=session.counts.filter(c=>c>=session.request.plan.reps).length;
  const status=!session.ended_at?"진행 중":session.status==="completed"?`${reached}/5단계 달성`:"중간에 마침";
  return <Link className="hm-record-item" href={session.ended_at?`/records?cycleId=${session.id}`:`/workout?cycleId=${session.id}`}>
    <span className="hm-record-main"><strong>{session.request.plan.exercise_name}</strong><span>{new Date(session.started_at).toLocaleDateString("ko-KR",{month:"long",day:"numeric",weekday:"short"})} · {status}</span></span>
    <span className="hm-record-count">{total}회</span><ChevronRight size={18} aria-hidden="true"/>
  </Link>;
}

/* ── 홈 ─────────────────────────────────────────────── */

export function CycleHome(){
  const router=useRouter(),command=useCommand();
  const [survey,setSurvey]=useState<IntakeDetail|null>(null),[active,setActive]=useState<Session|null>(null),[request,setRequest]=useState<Request|null>(null),[started,setStarted]=useState<string[]>([]),[loading,setLoading]=useState(true),[notice,setNotice]=useState<string|null>(null),[signedOut,setSignedOut]=useState(false),[condition,setCondition]=useState("recommended"),[focus,setFocus]=useState("recommended");
  useEffect(()=>{let alive=true;Promise.all([loadDetailedSurvey(),cycleCall("active"),cycleCall("latest-request"),cycleCall("records")]).then(([a,b,c,e])=>{if(!alive)return;
    if(a.state==="unauthorized"||(!b.ok&&b.code==="UNAUTHORIZED")){setSignedOut(true);setLoading(false);return;}
    if(a.state==="saved")setSurvey(a.submission);else if(a.state!=="not-found")setNotice(a.message);
    if(b.ok)setActive(b.data as Session|null);else setNotice(b.message);
    if(c.ok)setRequest(c.data as Request|null);
    if(e.ok)setStarted((e.data as Session[]).map(s=>s.request_id));
    setLoading(false);});return()=>{alive=false;};},[]);
  async function generate(){if(!survey)return;const value=await command.execute("generate",null,{survey_id:survey.id,survey_version:survey.version,catalog_version:"body-parts-v1",condition,...(focus==="recommended"?{}:{focus})});if(value)router.push(`/prepare?requestId=${(value as Request).id}`);}
  // 만들어 두고 아직 시작하지 않은 루틴만 다시 보여 준다. 이미 운동한 루틴은 기록 탭에 있다.
  const waiting=request&&(["queued","running"].includes(request.status)||(request.status==="succeeded"&&!started.includes(request.id)))?request:null;
  const resume=active?`/workout?cycleId=${active.id}`:null;
  const unauthorized=signedOut||command.code==="UNAUTHORIZED";

  return <section className="hm-cycle hm-home">
    <PageHead title="오늘도 한 단계씩."/>
    {loading?<div className="hm-skeleton" role="status"><span className="sr-only">저장된 조건을 확인하고 있어요.</span><span/><span/><span/></div>
    :unauthorized?<>
      <GemTrail/>
      <p className="hm-description">부위를 고르면 정면 카메라가 횟수를 세어 줘요. 다섯 단계를 마치면 보석이 완성돼요.</p>
      <LoginGate next="/" title="Google로 시작하기" description="로그인하면 조건과 기록이 계정에 저장되고, 다음 운동이 내 기록에 맞춰져요."/>
    </>
    :resume?<Panel tone="accent" title="하던 운동이 있어요"><p>횟수와 단계는 그대로 저장돼 있어요. 이어서 마무리해요.</p><Link className="hm-action" href={resume}>진행 중인 운동 이어 하기</Link></Panel>
    :!survey?<Panel tone="accent" title="먼저 내 운동 조건을 알려 주세요"><p>목표·경험·불편한 부위를 1분 안에 입력해요. 한 번 입력하면 다음부터 바로 시작할 수 있어요.</p><Link className="hm-action" href="/survey">내 운동 조건 입력하기</Link></Panel>
    :<>
      {waiting&&<Panel title={waiting.status==="succeeded"?"만들어 둔 루틴이 있어요":"루틴을 만들고 있어요"}><p>{waiting.status==="succeeded"?`${waiting.plan.exercise_name} ${waiting.plan.reps}회 × 5단계`:"준비 화면에서 카메라를 맞추는 동안 완성돼요."}</p><Link className="hm-action hm-action-secondary" href={`/prepare?requestId=${waiting.id}`}>이 루틴으로 준비하기</Link></Panel>}
      <InputOptions label="오늘 컨디션 (선택)" values={CONDITIONS.map(([,label])=>label)} selected={CONDITIONS.filter(([code])=>code===condition).map(([,label])=>label)} onChange={v=>setCondition(CONDITIONS.find(([,label])=>label===v)![0])}/>
      <InputOptions label="오늘 부위 (선택)" values={FOCUSES.map(([,label])=>label)} selected={FOCUSES.filter(([code])=>code===focus).map(([,label])=>label)} onChange={v=>setFocus(FOCUSES.find(([,label])=>label===v)![0])}/>
      <p className="hm-helper">팔·다리·코어·어깨·가슴·목 중 오늘 운동할 부위를 골라 주세요. 불편한 부위와 겹치는 동작은 제외해요.</p>
      <Panel title="내 운동 조건" action={<Link className="hm-chip-button" href={`/survey?id=${survey.id}`}>수정</Link>}>
        <ConditionSummary survey={survey}/>
        <Link className="hm-row-link" href={`/survey?id=${survey.id}&focus=limitations`}>새로 불편한 곳이 생겼어요<ChevronRight size={18} aria-hidden="true"/></Link>
      </Panel>
      <Link className="hm-row-link" href="/raid"><span><strong>보석 토벌</strong><span>모은 보석으로 룬을 새겨 적을 물리쳐요</span></span><ChevronRight size={18} aria-hidden="true"/></Link>
      <div className="hm-cta hm-sticky-cta">
        <button className="hm-action" disabled={command.busy} onClick={generate}>{command.busy?"준비 중":command.uncertain?"생성 요청 다시 확인":"루틴 만들고 카메라 준비"}</button>
      </div>
    </>}
    {!unauthorized&&<ErrorNote message={notice||command.message}/>}
  </section>;
}

/* ── 카메라 준비 ─────────────────────────────────────────── */

export function CyclePrepare({id}:{id:string}){
  const router=useRouter(),command=useCommand();const [request,setRequest]=useState<Request|null>(null),[error,setError]=useState<string|null>(null),[errorCode,setErrorCode]=useState<string|null>(null),[camera,setCamera]=useState(false),[cameraKey,setCameraKey]=useState(0),[cameraFailed,setCameraFailed]=useState(false),[confirmed,setConfirmed]=useState(false),[present,setPresent]=useState(false);
  useEffect(()=>{let alive=true;let timer:ReturnType<typeof setTimeout>;const poll=async()=>{const r=await cycleCall("request",id);if(!alive)return;if(r.ok){setRequest(r.data as Request);if(r.data&&["queued","running"].includes((r.data as Request).status))timer=setTimeout(poll,1500);}else{setError(r.message);setErrorCode(r.code);}};void poll();return()=>{alive=false;clearTimeout(timer);};},[id]);
  const failed=request?.status==="failed";const noCandidates=request?.error==="NO_CANDIDATES";const planReady=request?.status==="succeeded";
  // 화면 표시는 지금 사람이 보이는지 그대로 따른다. 시작 버튼은 한 번 인식된 뒤 유지해 버튼을 누르러 움직여도 깜빡이지 않게 한다.
  const onTracking=useCallback((t:boolean)=>{setPresent(t);if(t)setCamera(true);},[]);
  async function start(){if(!camera||!confirmed||!planReady)return;const s=await command.execute("start",id,{confirmed:true});if(s)router.push(`/workout?cycleId=${(s as Session).id}`);}
  if(errorCode==="UNAUTHORIZED"||command.code==="UNAUTHORIZED")return <section className="hm-cycle"><PageHead title="카메라 맞추기"/><LoginGate next={`/prepare?requestId=${id}`}/></section>;
  return <section className="hm-cycle hm-prepare">
    <PageHead title="카메라 맞추기" description={isFrontalMethod(request?.plan?.counter??"")?cameraGuide(request?.plan):isSquat(request?.plan)?"머리부터 발끝까지 화면에 들어오게 서 주세요.":"상체가 화면에 들어오게 앉거나 서 주세요."}/>
    {request&&!noCandidates&&!cameraFailed&&<PoseCamera key={cameraKey} presenceOnly rule={ruleFor(request.plan)} enabled onRepetition={noRepetition} onPause={()=>{setCameraFailed(true);setCamera(false);setPresent(false);}} onTracking={onTracking}><span>{present?"카메라에 잘 보여요":"화면 안에 들어와 주세요"}</span></PoseCamera>}
    {cameraFailed&&<Panel><p role="status">카메라 권한과 다른 앱의 사용 여부를 확인해 주세요. 카메라 확인 없이 운동을 시작하지 않아요.</p><button className="hm-action hm-action-secondary" onClick={()=>{setCameraKey(k=>k+1);setCameraFailed(false);}}>카메라 다시 켜기</button></Panel>}
    {planReady?<Panel>
        <h2>{request.plan.exercise_name}</h2>
        <ul className="hm-plan-facts"><li><strong>{request.plan.reps}회</strong><span>× 5단계</span></li><li><strong>{request.plan.rest_seconds}초</strong><span>휴식</span></li><li><strong>약 {Math.ceil(request.plan.estimated_seconds/60)}분</strong><span>예상</span></li></ul>
        <FocusNote exerciseId={request.plan.exercise_id}/>
        {isSquat(request.plan)&&<p className="hm-helper">스쿼트 인식은 시험 중이에요.</p>}
        <details className="hm-plan-details"><summary>시작 자세 · 중단 조건 · 추천 이유</summary><p>{request.plan.instructions.start}</p><p>{request.plan.instructions.mistake}</p><p>{request.plan.instructions.stop}</p><p>{request.plan.reason}</p>{request.explanation&&<p>{request.explanation}</p>}</details>
      </Panel>
    :failed?<Panel><p role="alert">{noCandidates?request.plan.reason:"루틴을 만들지 못했어요. 저장 조건을 확인하고 다시 요청해 주세요."}</p><Link className="hm-action" href="/">조건 확인하고 다시 만들기</Link></Panel>
    :<p role="status" className="hm-pending">카메라를 확인하는 동안 루틴을 만들고 있어요.</p>}
    <ErrorNote message={error||command.message}/>
    {!failed&&!cameraFailed&&<div className="hm-cta hm-sticky-cta hm-prepare-cta">
      {camera&&planReady?<>
        <label className="hm-check"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>루틴과 시작 자세를 확인했어요</label>
        <button className="hm-action" disabled={command.busy||!confirmed} onClick={start}>{command.uncertain?"시작 요청 다시 확인":"운동 시작"}</button>
      </>:<ul className="hm-ready-list" aria-label="시작 준비 상태">
        <li className={present?"is-done":""}>{present?"사람 인식됨":"사람 인식 불가"}</li>
        <li className={planReady?"is-done":""}>{planReady?"루틴 준비 완료":"루틴 만드는 중"}</li>
      </ul>}
    </div>}
  </section>;
}

/* ── 운동 중 ─────────────────────────────────────────────── */

export function CycleWorkout({id}:{id:string}){
  const router=useRouter(),command=useCommand();const [session,setSession]=useState<Session|null>(null),[error,setError]=useState<string|null>(null),[now,setNow]=useState(()=>Date.now()),[cameraKey,setCameraKey]=useState(0),[tracking,setTracking]=useState(false),[hardwareStopped,setHardwareStopped]=useState(false);
  const {execute}=command;
  const latest=useRef<Session|null>(null),wasTracking=useRef(false),lost=useRef(false),pausePending=useRef(false);
  const accept=useCallback((s:Session)=>{latest.current=s;setSession(s);if(["completed","stopped"].includes(s.status))router.replace(`/workout/complete?cycleId=${s.id}`);},[router]);
  const reload=useCallback(async()=>{const r=await cycleCall("session",id);if(r.ok&&r.data)accept(r.data as Session);else setError(r.ok?"운동을 찾을 수 없어요.":r.message);},[id,accept]);
  useEffect(()=>{let alive=true;cycleCall("session",id).then(r=>{if(alive){if(r.ok&&r.data)accept(r.data as Session);else setError(r.ok?"운동을 찾을 수 없어요.":r.message);}});const timer=setInterval(()=>setNow(Date.now()),250);return()=>{alive=false;clearInterval(timer);};},[id,accept]);
  const mutate=useCallback(async(op:string,extra:Record<string,unknown>={})=>{const s=latest.current;if(!s)return;const value=await execute(op,id,{version:s.version,...extra});if(value){accept(value as Session);if(op==="resume")setHardwareStopped(false);}},[id,execute,accept]);
  const reportTracking=useCallback((visible:boolean)=>{setTracking(visible);if(visible)wasTracking.current=true;else if(wasTracking.current)lost.current=true;},[]);
  // Preserve the loss event through a repetition response; don't race two versioned writes.
  useEffect(()=>{if(lost.current&&!command.busy&&!command.uncertain&&session&&!session.tracking_lost){lost.current=false;void mutate("tracking-lost");}},[tracking,command.busy,command.uncertain,session,mutate]);
  useEffect(()=>{if(pausePending.current&&!command.busy&&!command.uncertain&&session?.status==="active"){pausePending.current=false;void Promise.resolve().then(()=>mutate("pause"));}},[command.busy,command.uncertain,session,hardwareStopped,mutate]);
  const rest=session?.rest_until?Math.max(0,Math.ceil((Date.parse(session.rest_until)-now)/1000)):0;
  if(!session)return <section className="hm-cycle">{error?<><PageHead title="운동을 불러오지 못했어요."/><ErrorNote message={error}/><Link className="hm-action" href="/">홈으로</Link></>:<p role="status" className="hm-pending">운동을 불러오고 있어요.</p>}</section>;
  const plan=session.request.plan;
  const measuring=session.status==="active"&&!command.uncertain&&!hardwareStopped;
  return <section className="hm-cycle hm-workout">
    {/* 카메라가 켜져 있으면 첫 화면은 카메라와 안내만 두고 버튼·운동 팁은 스크롤해서 연다. 멈춘 동안에는 버튼까지 모아 보여 준다. */}
    <div className={`hm-workout-view${measuring?" is-measuring":""}`}>
    <header className="hm-page-head"><h1>{plan.exercise_name}</h1></header>
    <div className="hm-stage-head"><p className="hm-progress-title">보석 다듬기 {session.stage} / 5단계</p><GemTrail counts={session.counts} reps={plan.reps} current={session.stage}/></div>
    {measuring?<PoseCamera key={cameraKey} rule={ruleFor(plan)} enabled={!command.busy&&rest===0} resetWhenDisabled={rest>0} onRepetition={()=>void mutate("repetition")} onPause={()=>{pausePending.current=true;setHardwareStopped(true);}} onTracking={reportTracking}><strong className="hm-cycle-count"><b>{rest>0?rest:Math.max(0,plan.reps-session.counts[session.stage-1])}</b>{rest>0?"초 휴식":"회 남음"}</strong></PoseCamera>:<p role="status" className="hm-pending">{command.uncertain?"요청 결과를 확인할 때까지 측정을 멈췄어요.":"일시정지했어요. 횟수와 진행 단계는 그대로예요."}</p>}
    {isFrontalMethod(plan.counter??"")&&<p className="hm-helper">{cameraGuide(plan)}</p>}
    {rest>0&&<Panel><p>다음 단계 {plan.reps}회 · 휴식 중에는 세지 않아요.</p><div className="hm-button-row"><button className="hm-action" disabled={command.busy} onClick={()=>void mutate("rest",{seconds:0})}>바로 시작</button><button className="hm-action hm-action-secondary" disabled={command.busy} onClick={()=>void mutate("rest",{seconds:Math.min(1800,rest+60)})}>1분 더 쉬기</button></div></Panel>}
    <FocusNote exerciseId={plan.exercise_id}/>
    <p className="hm-helper">{plan.instructions.stop}</p>
    {command.uncertain?<button className="hm-action" onClick={()=>void command.retry().then(v=>{if(v)accept(v as Session);})}>이전 요청 결과 다시 확인</button>
    :measuring&&<p className="hm-scroll-hint">아래로 내리면 일시정지·멈추기 버튼이 있어요 ↓</p>}
    <ErrorNote message={command.message||error}/>{command.message&&!command.uncertain&&<button className="hm-action hm-action-secondary" onClick={()=>void reload()}>저장된 상태 다시 불러오기</button>}
    </div>
    {!command.uncertain&&<div className="hm-workout-actions">
      <button className="hm-action hm-action-secondary" disabled={command.busy} onClick={()=>{if(session.status==="paused")setCameraKey(k=>k+1);void mutate(session.status==="paused"?"resume":"pause");}}>{session.status==="paused"?"다시 시작":"일시정지"}</button>
      <button className="hm-action hm-action-danger" disabled={command.busy} onClick={()=>void mutate("stop",{reason:"pain"})}>아파서 멈추기</button><button className="hm-action hm-action-secondary" disabled={command.busy} onClick={()=>void mutate("stop",{reason:session.tracking_lost?"tracking":"voluntary"})}>여기까지 운동하기</button>
    </div>}
    <details className="hm-workout-tips"><summary>인식이 잘 안 되나요? 운동 팁</summary>
      <ul>
        <li>카메라를 고정하고 밝은 곳에서 운동해 주세요.</li>
        {!isSquat(plan)&&!isFrontalMethod(plan.counter??"")&&<li>정면에서 상체가 화면 중앙에 오도록 맞춰 주세요.</li>}
        <li>{plan.instructions.start}</li>
        <li>{plan.instructions.mistake}</li>
      </ul>
    </details>
  </section>;
}

/* ── 완료·만족도 ─────────────────────────────────────────── */

export function CycleComplete({id}:{id:string}){
  const [session,setSession]=useState<Session|null>(null),[error,setError]=useState<string|null>(null);const command=useCommand();
  const [effort,setEffort]=useState<string|null>(null),[duration,setDuration]=useState<string|null>(null),[score,setScore]=useState<number|null>(null),[comment,setComment]=useState(""),[keywords,setKeywords]=useState<string[]>([]),[preview,setPreview]=useState<KeywordPreview|null>(null),[reviewed,setReviewed]=useState(false);
  useEffect(()=>{let alive=true;cycleCall("session",id).then(r=>{if(alive){if(r.ok)setSession(r.data as Session);else setError(r.message);}});return()=>{alive=false;};},[id]);
  function toggle(k:string){setKeywords(v=>v.includes(k)?v.filter(x=>x!==k):[...v.filter(x=>!(k==="more_rest"&&x==="less_rest")&&!(k==="less_rest"&&x==="more_rest")),k]);}
  async function inspect(){const r=await cycleCall("keywords/preview",null,{comment});if(r.ok){setPreview(r.data as KeywordPreview);setReviewed(true);}else setError(r.message);}
  async function submit(skip:boolean){if(!session)return;if(!skip&&comment.trim()&&!reviewed){setError("자유 의견에서 반영할 내용을 먼저 확인해 주세요.");return;}const r=await command.execute("feedback",id,{version:session.version,skip,effort:skip?null:effort,duration_feedback:skip?null:duration,satisfaction:skip?null:score,comment:skip?"":comment,keywords:skip?[]:keywords});if(r)setSession(r as Session);}
  if(!session)return <section className="hm-cycle">{error?<><PageHead title="결과를 불러오지 못했어요."/><ErrorNote message={error}/><Link className="hm-action" href="/records">기록으로 가기</Link></>:<p role="status" className="hm-pending">결과를 불러오고 있어요.</p>}</section>;
  if(!["completed","stopped"].includes(session.status))return <section className="hm-cycle"><PageHead title="아직 운동 중이에요." description="횟수와 단계는 그대로 저장돼 있어요."/><Link className="hm-action" href={`/workout?cycleId=${id}`}>이어서 운동하기</Link></section>;
  const reached=session.counts.filter(c=>c>=session.request.plan.reps).length;
  const asking=session.status==="completed"&&session.feedback_status==="pending";
  return <section className="hm-cycle">
    <PageHead title={session.status==="completed"?"다섯 단계 완료.":"오늘은 여기까지."}/>
    <Panel tone="accent">
      <div className="hm-result">
        {session.gem&&<Gem state={session.gem==="polished"?"polished":"matte"}/>}
        <div><strong className="hm-cycle-count">{session.counts.reduce((a,b)=>a+b,0)}회</strong><p>{session.request.plan.exercise_name} · {reached}단계 달성</p></div>
      </div>
      <p>{session.gem?session.gem==="polished"?"보석을 완성했어요.":session.gem==="dull"?"조금 쉬어가도 괜찮아요. 다음 횟수를 줄여볼게요.":"조금씩 다듬어 가고 있어요.":"통증이나 판정 누락으로 멈춘 기록에는 보석 불이익을 주지 않아요."}</p>
    </Panel>
    {asking?<>
      <div className="hm-panel-head"><h2>오늘 운동은 어땠나요?</h2></div>
      <p className="hm-helper">모두 선택 사항이에요. 답한 내용만 다음 운동에 참고해요.</p>
      <fieldset disabled={command.busy||command.uncertain} className="hm-cycle-fieldset">
        <InputOptions label="운동 강도" values={["가벼웠어요","적당했어요","힘들었어요"]} selected={effort?[["light","normal","hard"].indexOf(effort)].map(i=>["가벼웠어요","적당했어요","힘들었어요"][i]):[]} onChange={v=>{const code=["light","normal","hard"][["가벼웠어요","적당했어요","힘들었어요"].indexOf(v)];setEffort(effort===code?null:code);}}/>
        <InputOptions label="운동 시간" values={["짧았어요","적당했어요","길었어요"]} selected={duration?[["short","normal","long"].indexOf(duration)].map(i=>["짧았어요","적당했어요","길었어요"][i]):[]} onChange={v=>{const code=["short","normal","long"][["짧았어요","적당했어요","길었어요"].indexOf(v)];setDuration(duration===code?null:code);}}/>
        <InputOptions label="루틴 만족도" values={["1점","2점","3점","4점","5점"]} selected={score?[`${score}점`]:[]} onChange={v=>setScore(score===parseInt(v)?null:parseInt(v))}/>
        <InputOptions label="다음엔 이렇게" values={["other_area","same_exercise","variety","more_rest","less_rest"].map(k=>keywordLabels[k])} selected={keywords.map(k=>keywordLabels[k])} multiple onChange={v=>toggle(Object.keys(keywordLabels).find(k=>keywordLabels[k]===v)!)}/>
        <label htmlFor="cycle-comment">자유 의견 · 최대 500자</label><textarea id="cycle-comment" maxLength={500} value={comment} onChange={e=>{setComment(e.target.value);setReviewed(false);setPreview(null);setKeywords(v=>v.filter(k=>!k.startsWith("prefer_")&&!k.startsWith("avoid_")));}}/>
        {comment.trim()&&<button className="hm-action hm-action-secondary" onClick={()=>void inspect()}>반영할 내용 확인</button>}
        {preview&&<><p>반영할 내용만 직접 골라 주세요. 원문은 AI에 보내지 않아요.</p>{preview.keywords.length>0?<InputOptions label="확인한 선호도" values={preview.keywords.map(k=>keywordLabels[k])} selected={keywords.map(k=>keywordLabels[k])} multiple onChange={v=>toggle(Object.keys(keywordLabels).find(k=>keywordLabels[k]===v)!)}/>:<p>자동으로 추린 선호도는 없어요.</p>}{preview.pain&&<Link className="hm-action hm-action-secondary" href="/survey?focus=limitations">불편한 부위를 저장 조건에 추가하기</Link>}</>}
      </fieldset>
      <div className="hm-button-row"><button className="hm-action hm-action-secondary" disabled={command.busy||command.uncertain} onClick={()=>void submit(true)}>건너뛰기</button><button className="hm-action" disabled={command.busy} onClick={()=>void submit(false)}>{command.uncertain?"이전 제출 다시 확인":"답변 저장"}</button></div>
    </>:<p role="status" className="hm-helper">{session.feedback_status==="submitted"?"답변을 저장했어요. 다음 운동에 반영할게요.":"답변 없이도 운동 기록은 남아 있어요."}</p>}
    <ErrorNote message={command.message||error}/>
    {!asking&&<div className="hm-cta"><Link className="hm-action" href="/">다음 운동 준비하기</Link><Link className="hm-action hm-action-secondary" href="/profile">성장 육각형 보기</Link></div>}
  </section>;
}

/* ── 지난 기록 상세 ─────────────────────────────────────── */

const STOP_LABELS:Record<string,string>={pain:"통증으로 멈춤",tracking:"카메라 인식이 끊겨 멈춤",voluntary:"중간에 마침"};

/** 기록 목록에서 여는 읽기 전용 화면. 설문과 다음 운동 안내는 운동 직후의 완료 화면(CycleComplete)에만 둔다. */
export function CycleRecordDetail({id}:{id:string}){
  const [session,setSession]=useState<Session|null>(null),[error,setError]=useState<string|null>(null),[signedOut,setSignedOut]=useState(false);
  useEffect(()=>{let alive=true;cycleCall("session",id).then(r=>{if(!alive)return;if(r.ok&&r.data)setSession(r.data as Session);else if(!r.ok&&r.code==="UNAUTHORIZED")setSignedOut(true);else setError(r.ok?"기록을 찾을 수 없어요.":r.message);});return()=>{alive=false;};},[id]);
  const back=<Link className="hm-action hm-action-secondary" href="/records">기록 목록으로</Link>;
  if(signedOut)return <section className="hm-cycle"><PageHead title="운동 기록"/><LoginGate next={`/records?cycleId=${id}`}/></section>;
  if(!session)return <section className="hm-cycle">{error?<><PageHead title="기록을 불러오지 못했어요."/><ErrorNote message={error}/>{back}</>:<p role="status" className="hm-pending">기록을 불러오고 있어요.</p>}</section>;
  if(!session.ended_at)return <section className="hm-cycle"><PageHead title="아직 운동 중이에요." description="횟수와 단계는 그대로 저장돼 있어요."/><Link className="hm-action" href={`/workout?cycleId=${id}`}>이어서 운동하기</Link>{back}</section>;
  const plan=session.request.plan,started=new Date(session.started_at);
  const reached=session.counts.filter(c=>c>=plan.reps).length;
  return <section className="hm-cycle">
    <PageHead title={started.toLocaleDateString("ko-KR",{month:"long",day:"numeric",weekday:"short"})} description={`${started.toLocaleTimeString("ko-KR",{hour:"numeric",minute:"2-digit"})} 시작 · ${session.status==="completed"?"다섯 단계를 마침":STOP_LABELS[session.stop_reason??""]??"중간에 마침"}`}/>
    <Panel tone="accent">
      <div className="hm-result">
        {session.gem&&<Gem state={session.gem==="polished"?"polished":"matte"}/>}
        <div><strong className="hm-cycle-count">{session.counts.reduce((a,b)=>a+b,0)}회</strong><p>{plan.exercise_name} · {reached}/5단계 달성</p></div>
      </div>
    </Panel>
    <Panel title="단계별 횟수" action={<span className="hm-badge">목표 {plan.reps}회</span>}>
      <GemTrail counts={session.counts} reps={plan.reps} showCounts/>
    </Panel>
    {back}
  </section>;
}

/* ── 프로필 ─────────────────────────────────────────────── */

export function CycleProfileScreen(){
  const [profile,setProfile]=useState<Profile|null>(null),[records,setRecords]=useState<Session[]|null>(null),[survey,setSurvey]=useState<IntakeDetail|null>(null),[error,setError]=useState<string|null>(null),[signedOut,setSignedOut]=useState(false),[loading,setLoading]=useState(true);
  useEffect(()=>{let alive=true;Promise.all([cycleCall("profile/summary"),cycleCall("records"),loadDetailedSurvey()]).then(([p,r,s])=>{if(!alive)return;
    if((!p.ok&&p.code==="UNAUTHORIZED")||s.state==="unauthorized"){setSignedOut(true);setLoading(false);return;}
    if(p.ok)setProfile(p.data as Profile);else setError(p.message);
    if(r.ok)setRecords(r.data as Session[]);else setError(r.message);
    if(s.state==="saved")setSurvey(s.submission);
    setLoading(false);});return()=>{alive=false;};},[]);
  const radarState:RadarState=loading?"loading":!profile?"unavailable":profile.status==="collecting"?"collecting":"ready";
  return <section className="hm-cycle hm-profile">
    <PageHead title="프로필"/>
    <Panel title="성장 육각형" action={profile&&<span className="hm-badge">{profile.status==="collecting"?`${profile.sample_count} / 3회`:`기록 ${profile.sample_count}회`}</span>}>
      <GrowthRadar profile={profile} state={signedOut?"unavailable":radarState}/>
      {signedOut?<p className="hm-helper">로그인하면 내 운동 기록으로 육각형을 채워요.</p>
      :loading?<p role="status" className="hm-helper">기록을 확인하고 있어요.</p>
      :profile?.status==="collecting"?<p className="hm-helper">운동을 3회 마치면 육각형이 채워져요. 계산할 수 없는 항목은 0점이 아니라 &lsquo;자료 없음&rsquo;으로 보여 줘요.</p>
      :profile?<>
        <p className="hm-helper">{profile.note}</p>
        <p className="hm-helper">최근 7일 측정된 활동 {Math.round(profile.recent_active_ms/60000)}분 · 정자세 승급 {profile.promotions}회</p>
      </>:null}
    </Panel>
    {signedOut?<LoginGate next="/profile"/>:<>
      <ErrorNote message={error}/>
      <Panel title="최근 운동" action={records&&records.length>0&&<Link className="hm-chip-button" href="/records">전체 보기</Link>}>
        {records===null?<p className="hm-helper">{loading?"기록을 확인하고 있어요.":"기록을 불러오지 못했어요."}</p>
        :records.length?<div className="hm-record-list">{records.slice(0,3).map(s=><RecordRow key={s.id} session={s}/>)}</div>
        :<><p>아직 저장된 운동이 없어요. 첫 운동을 마치면 여기에 쌓여요.</p><Link className="hm-action hm-action-secondary" href="/">첫 운동 시작하기</Link></>}
      </Panel>
      <Panel title="내 운동 조건" action={survey&&<Link className="hm-chip-button" href={`/survey?id=${survey.id}&from=profile`}>수정</Link>}>
        {survey?<ConditionSummary survey={survey}/>:loading?<p className="hm-helper">조건을 확인하고 있어요.</p>:<><p>아직 저장된 조건이 없어요.</p><Link className="hm-action hm-action-secondary" href="/survey">내 운동 조건 입력하기</Link></>}
      </Panel>
      <form action={signOut} className="hm-signout"><button type="submit" className="hm-action hm-action-ghost">로그아웃</button></form>
    </>}
  </section>;
}

/* ── 기록 ─────────────────────────────────────────────── */

/** 새 운동 흐름의 기록 목록. 이전 버전(v1) 기록은 records 페이지에서 아래에 따로 붙인다. */
export function CycleRecordList(){
  const [records,setRecords]=useState<Session[]|null>(null),[error,setError]=useState<string|null>(null),[signedOut,setSignedOut]=useState(false);
  useEffect(()=>{let alive=true;cycleCall("records").then(r=>{if(!alive)return;if(r.ok)setRecords(r.data as Session[]);else if(r.code==="UNAUTHORIZED")setSignedOut(true);else setError(r.message);});return()=>{alive=false;};},[]);
  if(signedOut)return <LoginGate next="/records"/>;
  const total=records?.reduce((sum,s)=>sum+s.counts.reduce((a,b)=>a+b,0),0)??0;
  const done=records?.filter(s=>s.status==="completed").length??0;
  return <>
    {records&&records.length>0&&<ul className="hm-stat-row"><li><strong>{records.length}</strong><span>운동한 횟수</span></li><li><strong>{done}</strong><span>5단계 완료</span></li><li><strong>{total}</strong><span>누적 반복</span></li></ul>}
    <Panel>
      {error?<ErrorNote message={error}/>
      :records===null?<p role="status" className="hm-helper">기록을 불러오고 있어요.</p>
      :records.length?<div className="hm-record-list">{records.map(s=><RecordRow key={s.id} session={s}/>)}</div>
      :<><p>아직 저장된 운동이 없어요. 첫 운동을 마치면 여기에 쌓여요.</p><Link className="hm-action hm-action-secondary" href="/">첫 운동 시작하기</Link></>}
    </Panel>
  </>;
}
