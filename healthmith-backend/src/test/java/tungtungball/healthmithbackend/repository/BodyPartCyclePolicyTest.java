package tungtungball.healthmithbackend.repository;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import static org.junit.jupiter.api.Assertions.*;

class BodyPartCyclePolicyTest extends PostgresIntegrationSupport {
    final JsonMapper mapper = JsonMapper.builder().build();
    JsonNode plan(String focus, String priority, String limits, String previous, String prior) {
        var a = "{\"goal\":\"strength\",\"experience\":\"beginner\",\"available_minutes\":10,\"priority_body_parts\":"+priority+",\"limitations\":"+limits+"}";
        return mapper.readTree(ADMIN.sql("SELECT private.cycle_plan(CAST(:a AS jsonb),jsonb_populate_record(null::private.cycle_sessions,CAST(:s AS jsonb)),jsonb_populate_record(null::private.cycle_requests,CAST(:r AS jsonb)),CAST(:p AS jsonb))::text AS result")
            .bind("a",a).bind("s",previous).bind("r",prior).bind("p","{\"catalog_version\":\"body-parts-v1\",\"condition\":\"hard\",\"focus\":\""+focus+"\"}")
            .map((r,m)->r.get("result",String.class)).one().block());
    }
    JsonNode plan(String focus, String priority, String limits) { return plan(focus,priority,limits,"{}","{}"); }
    @Test void everyFocusHasDistinctCatalogAndCounter() {
        for (var row : new String[][]{{"arms","push_up_knee","frontal-pushup"},{"legs","squat_bodyweight","squat-knee-hip"},{"core","standing_side_bend","frontal-side-bend"},{"shoulder","standing_arm_raise","frontal-arm-raise"},{"chest","standing_chest_fly","frontal-chest-fly"},{"neck","seated_neck_tilt","frontal-neck-tilt"}}) {
            var p=plan(row[0],"[]","[]");assertEquals(row[1],p.path("exercise_id").asString());assertEquals(row[2],p.path("counter").asString());
            assertEquals(5,p.path("stages").asInt());assertTrue(p.path("reps").asInt()<=15);assertTrue(p.path("rest_seconds").asInt()<=1800);
        }
    }
    @Test void newPrioritiesAreUsedByRecommendedAndRotate() {
        for(String area:new String[]{"core","shoulder","chest","neck"}) assertEquals(area,plan("recommended","[\""+area+"\"]","[]").path("body_part").asString());
        var p=plan("recommended","[\"core\",\"chest\"]","[]","{}","{\"plan\":{\"family\":\"side_bend\"}}");assertEquals("chest",p.path("body_part").asString());
    }
    @Test void discomfortBlocksNewExerciseAndNoCandidateFailsClosed() {
        for(var row:new String[][]{{"core","lower_back"},{"shoulder","shoulder"},{"chest","elbow"},{"neck","neck"}})
            for(String severity:new String[]{"mild","moderate","severe"}) for(String side:new String[]{"left","right","both"}) {
                String limits="[{\"part\":\""+row[1]+"\",\"side\":\""+side+"\",\"severity\":\""+severity+"\"}]";
                assertTrue(plan(row[0],"[]",limits).path("blocked").asBoolean());
                assertTrue(plan("recommended","[\""+row[0]+"\"]",limits).path("blocked").asBoolean());
            }
        assertEquals("chest",plan("recommended","[\"core\",\"chest\"]","[{\"part\":\"hip\",\"severity\":\"mild\"}]").path("body_part").asString());
        assertTrue(plan("unknown","[]","[]").path("blocked").asBoolean());
    }
    @Test void oldClientDoesNotReceiveNewCounterFromStoredPriorities() {
        var result = ADMIN.sql("SELECT private.cycle_plan('{\"goal\":\"habit\",\"experience\":\"beginner\",\"available_minutes\":20,\"priority_body_parts\":[\"neck\"],\"limitations\":[]}'::jsonb,null::private.cycle_sessions,null::private.cycle_requests,'{\"condition\":\"recommended\"}'::jsonb)->>'counter' AS result")
            .map((r,m)->r.get("result",String.class)).one().block();
        assertEquals("frontal-pushup",result);
    }
    @Test void ladderKeepsFamiliesSeparateAndNeckHasLowerCap() {
        String session="{\"id\":\"20000000-0000-4000-8000-000000000001\",\"counts\":[15,15,15,15,15],\"tracking_lost\":false,\"feedback\":{\"effort\":\"light\"}}";
        String prior="{\"snapshot\":{\"experience\":\"beginner\"},\"plan\":{\"family\":\"neck_tilt\",\"variant\":\"neck_tilt\",\"baseline_reps\":15,\"reps\":15}}";
        var p=plan("neck","[]","[]",session,prior);assertEquals(5,p.path("reps").asInt());assertEquals(5,p.path("baseline_reps").asInt());
        var q=plan("chest","[]","[]",session,prior);assertEquals("chest_fly",q.path("family").asString());assertEquals(5,q.path("baseline_reps").asInt());
    }
}
