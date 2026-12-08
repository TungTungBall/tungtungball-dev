package tungtungball.healthmithbackend.repository;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;
import org.springframework.test.web.reactive.server.WebTestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.reactive.server.SecurityMockServerConfigurers.*;

/** 룬 캐스터 토벌: 완료한 세트마다 보석 3~5개, 시전마다 1개 사용, 인식 실패는 파손, 0개면 전투 종료, 소유자 격리. */
@SpringBootTest
class RaidIntegrationTest extends PostgresIntegrationSupport {
 @Autowired ApplicationContext context;@Autowired JsonMapper mapper;WebTestClient client;
 static final String OWNER="20000000-0000-4000-8000-000000000001",OTHER="20000000-0000-4000-8000-000000000002";
 static final String KENAZ="{\"strokes\":[[[210,15],[165,60],[120,105],[75,150],[120,195],[165,240],[210,285]]]}";
 static final String SCRIBBLE="{\"strokes\":[[[0,0],[300,10],[5,290],[290,300],[10,150],[280,140]],[[150,0],[140,300]],[[0,80],[300,220]]]}";
 @BeforeEach void setup(){
  ADMIN.sql("TRUNCATE private.raid_receipts,private.raid_gem_spends,private.raid_battles,private.raid_progress,private.cycle_receipts,private.cycle_sessions,private.cycle_requests CASCADE").then().block();
  client=WebTestClient.bindToApplicationContext(context).apply(springSecurity()).configureClient().build().mutateWith(mockJwt().jwt(j->j.subject(OWNER)));
 }
 /** 계획 3회로 sets개 세트를 완료하고 끝난 운동 1개를 만든다. 설문 FK는 이 검사의 대상이 아니므로 복제 모드로 넣는다. */
 void gems(int sets){StringBuilder counts=new StringBuilder("{");for(int i=1;i<=5;i++)counts.append(i<=sets?"3":"0").append(i<5?",":"}");
  ADMIN.sql("SET session_replication_role=replica; WITH r AS (INSERT INTO private.cycle_requests(user_id,survey_id,survey_version,snapshot,preworkout,plan,status) VALUES('"+OWNER+"',gen_random_uuid(),1,'{}','{}','{\"reps\":3}','succeeded') RETURNING id) INSERT INTO private.cycle_sessions(user_id,request_id,status,counts,stage,ended_at) SELECT '"+OWNER+"',id,'stopped','"+counts+"',5,clock_timestamp() FROM r; SET session_replication_role=origin;").then().block();}
 JsonNode post(WebTestClient c,String op,String id,String body,int status){return mapper.readTree(c.post().uri("/api/v2/raid/"+op+(id==null?"":"?id="+id)).header("Idempotency-Key",UUID.randomUUID().toString()).header("Content-Type","application/json").bodyValue(body).exchange().expectStatus().isEqualTo(status).expectBody(String.class).returnResult().getResponseBody());}
 JsonNode get(String op){return mapper.readTree(client.get().uri("/api/v2/raid/"+op).exchange().expectStatus().isOk().expectBody(String.class).returnResult().getResponseBody());}

 @Test void everyCastSpendsAGemAndFailureBreaksIt(){
  assertEquals("NO_GEMS",post(client,"start",null,"{}",409).path("code").asString());
  gems(0);assertEquals(0,get("state").path("gems_available").asInt());
  gems(1);int total=get("state").path("gems_available").asInt();assertTrue(total>=3&&total<=5,"세트 1개는 보석 3~5개: "+total);
  var battle=post(client,"start",null,"{}",200).path("battle");String id=battle.path("id").asString();
  assertEquals("frost_wolf",battle.path("encounter").path("id").asString());
  post(client,"start",null,"{}",409);
  var other=client.mutateWith(mockJwt().jwt(j->j.subject(OTHER)));
  post(other,"cast",id,"{\"rune\":\"kenaz\",\"drawing\":"+KENAZ+"}",404);
  var hit=post(client,"cast",id,"{\"rune\":\"kenaz\",\"drawing\":"+KENAZ+"}",200);
  assertEquals("applied",hit.path("cast").path("status").asString());assertEquals(total-1,hit.path("gems_available").asInt());
  assertEquals("COOLDOWN_ACTIVE",post(client,"cast",id,"{\"rune\":\"kenaz\",\"drawing\":"+KENAZ+"}",409).path("code").asString());
  assertEquals(total-1,get("state").path("gems_available").asInt());
  var broken=post(client,"cast",id,"{\"rune\":\"sowilo\",\"drawing\":"+KENAZ+"}",200);
  assertEquals("broken",broken.path("cast").path("status").asString());assertEquals(total-2,broken.path("gems_available").asInt());
  JsonNode last=broken;for(int left=total-2;left>0;left--)last=post(client,"cast",id,"{\"rune\":null,\"drawing\":"+SCRIBBLE+"}",200);
  assertEquals("lost",last.path("battle").path("status").asString());assertEquals("out_of_gems",last.path("battle").path("end_reason").asString());
  assertEquals(0,get("state").path("gems_available").asInt());
 }
 @Test void retreatKeepsSpentGemsAndRejectsBadInput(){
  gems(2);int total=get("state").path("gems_available").asInt();assertTrue(total>=6&&total<=10);
  String id=post(client,"start",null,"{}",200).path("battle").path("id").asString();
  post(client,"cast",id,"{\"rune\":\"kenaz\",\"drawing\":{\"strokes\":[[[1,2]]]}}",400);
  post(client,"cast",id,"{\"rune\":\"kenaz\",\"drawing\":"+KENAZ+",\"damage\":999}",400);
  post(client,"end",id,"{\"reason\":\"won\"}",400);
  assertEquals("retreat",post(client,"end",id,"{\"reason\":\"retreat\"}",200).path("battle").path("end_reason").asString());
  post(client,"cast",id,"{\"rune\":\"kenaz\",\"drawing\":"+KENAZ+"}",409);
  assertEquals(total,get("state").path("gems_available").asInt());
 }
}
