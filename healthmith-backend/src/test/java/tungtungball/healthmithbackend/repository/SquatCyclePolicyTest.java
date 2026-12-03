package tungtungball.healthmithbackend.repository;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import static org.junit.jupiter.api.Assertions.*;

/** 20261130000000_add_squat_cycle.sql: 운동 계열 선택과 스쿼트 사다리. 수치는 팀 확인 전 초기값이다. */
class SquatCyclePolicyTest extends PostgresIntegrationSupport {
 final JsonMapper m=JsonMapper.builder().build();
 static final String NO_PREVIOUS="{}";
 String survey(String experience,String limits,String priority){return "{\"goal\":\"habit\",\"experience\":\""+experience+"\",\"available_minutes\":10,\"limitations\":"+limits+",\"priority_body_parts\":"+priority+"}";}
 /** 직전 기록 하나를 만든다. family가 null이면 이 마이그레이션 전의 푸시업 계획과 같다. */
 String[] previous(String family,String variant,int n,String effort,int achieved){
  var s=m.createObjectNode().put("id","20000000-0000-4000-8000-000000000001").put("tracking_lost",false);var counts=s.putArray("counts");for(int i=0;i<5;i++)counts.add(achieved);s.putObject("feedback").put("effort",effort);
  var r=m.createObjectNode();r.putObject("snapshot").put("experience","beginner");var p=r.putObject("plan").put("variant",variant).put("baseline_reps",n).put("reps",n);if(family!=null)p.put("family",family);
  return new String[]{s.toString(),r.toString()};
 }
 JsonNode plan(String a,String[] prev,String pre){
  String s=prev==null?NO_PREVIOUS:prev[0],r=prev==null?NO_PREVIOUS:prev[1];
  return m.readTree(ADMIN.sql("SELECT private.cycle_plan(CAST(:a AS jsonb),jsonb_populate_record(null::private.cycle_sessions,CAST(:s AS jsonb)),jsonb_populate_record(null::private.cycle_requests,CAST(:r AS jsonb)),CAST(:pre AS jsonb))::text AS result").bind("a",a).bind("s",s).bind("r",r).bind("pre",pre).map((row,meta)->row.get("result",String.class)).one().block());
 }
 static final String RECOMMENDED="{\"condition\":\"recommended\"}";

 @Test void catalogHasSquatWithCounterAndLoadedJoints(){
  var row=ADMIN.sql("SELECT family,body_part,counter,loaded_parts::text AS parts FROM private.cycle_catalog WHERE id='squat_bodyweight'").map((r,meta)->r.get("family",String.class)+"/"+r.get("body_part",String.class)+"/"+r.get("counter",String.class)+"/"+r.get("parts",String.class)).one().block();
  assertEquals("squat/legs/squat-knee-hip/{lower_back,hip,knee,ankle}",row);
  assertEquals(0L,ADMIN.sql("SELECT count(*) AS n FROM private.cycle_catalog WHERE family IS NULL OR counter IS NULL").map((r,meta)->r.get("n",Long.class)).one().block());
 }
 @Test void withoutLegPriorityFirstPlanIsPushUp(){
  var p=plan(survey("beginner","[]","[\"arms\"]"),null,RECOMMENDED);assertEquals("push_up_knee",p.path("exercise_id").asString());assertEquals("push_up",p.path("family").asString());assertEquals("frontal-pushup",p.path("counter").asString());
 }
 @Test void recommendedAlternatesWithoutLegPriority(){
  var a=survey("beginner","[]","[\"arms\"]");
  var afterPush=plan(a,previous(null,"knee",6,"light",6),RECOMMENDED);assertEquals("squat",afterPush.path("family").asString());assertTrue(afterPush.path("reason").asString().startsWith("지난번에 상체를 해서 오늘은 하체예요."));
  assertEquals("push_up",plan(a,previous("squat","squat",5,"light",5),RECOMMENDED).path("family").asString());
 }
 @Test void focusLegsPicksSquatWithExperienceStart(){
  for(var c:new String[][]{{"beginner","5"},{"occasional","8"},{"regular","10"}}){var p=plan(survey(c[0],"[]","[]"),null,"{\"condition\":\"recommended\",\"focus\":\"legs\"}");
   assertEquals("squat_bodyweight",p.path("exercise_id").asString());assertEquals("squat-knee-hip",p.path("counter").asString());assertEquals(Integer.parseInt(c[1]),p.path("reps").asInt());}
  assertEquals("push_up_knee",plan(survey("beginner","[]","[\"legs\"]"),null,"{\"condition\":\"recommended\",\"focus\":\"upper\"}").path("exercise_id").asString());
 }
 @Test void legPriorityAlternatesAndKeepsEachLadderSeparate(){
  var a=survey("beginner","[]","[\"legs\"]");
  var first=plan(a,null,RECOMMENDED);assertEquals("squat",first.path("family").asString());
  // 이전 계획(family 없음)은 푸시업으로 본다. 다음은 하체, 스쿼트 사다리는 직전 푸시업 횟수를 쓰지 않는다.
  var afterPush=plan(a,previous(null,"knee",6,"light",6),RECOMMENDED);assertEquals("squat",afterPush.path("family").asString());assertEquals(5,afterPush.path("reps").asInt());assertTrue(afterPush.path("reason").asString().startsWith("지난번에 상체를 해서 오늘은 하체예요."));
  var afterSquat=plan(a,previous("squat","squat",5,"light",5),RECOMMENDED);assertEquals("push_up",afterSquat.path("family").asString());
  var sameSquat=plan(a,previous("squat","squat",5,"light",5),"{\"condition\":\"recommended\",\"focus\":\"legs\"}");assertEquals(6,sameSquat.path("reps").asInt());
  var hardSquat=plan(a,previous("squat","squat",5,"hard",5),"{\"condition\":\"recommended\",\"focus\":\"legs\"}");assertEquals(4,hardSquat.path("reps").asInt());assertEquals("squat",hardSquat.path("variant").asString());
 }
 @Test void blockedPushUpFallsBackToSquatButKneeBlocksSquat(){
  var wrist=plan(survey("occasional","[{\"part\":\"wrist\",\"side\":\"both\",\"severity\":\"severe\"}]","[]"),null,RECOMMENDED);assertEquals("squat_bodyweight",wrist.path("exercise_id").asString());assertTrue(wrist.path("reason").asString().startsWith("푸시업은 제한 조건으로 제외해서"));
  var knee=plan(survey("beginner","[{\"part\":\"knee\",\"side\":\"left\",\"severity\":\"mild\"}]","[\"legs\"]"),null,RECOMMENDED);assertTrue(knee.path("blocked").asBoolean());assertTrue(knee.path("reason").asString().contains("제한 조건에 맞는 푸시업이 없어요"));
  var kneeLegs=plan(survey("occasional","[{\"part\":\"knee\",\"side\":\"left\",\"severity\":\"mild\"}]","[]"),null,"{\"condition\":\"recommended\",\"focus\":\"legs\"}");assertTrue(kneeLegs.path("blocked").asBoolean());assertTrue(kneeLegs.path("reason").asString().startsWith("제한 조건에 맞는 스쿼트가 없어요."));
  var mildHip=plan(survey("beginner","[{\"part\":\"hip\",\"side\":\"left\",\"severity\":\"mild\"}]","[]"),null,"{\"condition\":\"recommended\",\"focus\":\"legs\"}");assertEquals(4,mildHip.path("reps").asInt());
 }
}
