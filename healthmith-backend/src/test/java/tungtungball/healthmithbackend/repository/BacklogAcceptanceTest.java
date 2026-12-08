package tungtungball.healthmithbackend.repository;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpMethod;
import tools.jackson.databind.JsonNode;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
class BacklogAcceptanceTest extends ReactiveApiIntegrationSupport {
    @ParameterizedTest
    @ValueSource(ints = {1, 10})
    @DisplayName("US-01 강도 경계값과 제약·우선 부위 순서를 별도로 보존")
    void surveyPreservesIntensityAndBodyPartOrder(int intensity) {
        JsonNode input = mapper.readTree("""
                {"physical_limitations":{"present":true,"body_parts":["허리"]},
                 "purpose":{"type":"자유 입력","custom_text":"오래 걷고 싶다"},
                 "intensity":%d,"priority_body_parts":["하체","상체"]}
                """.formatted(intensity));
        JsonNode saved = post("/api/survey-submissions", Map.of("answers", input), 201);
        assertEquals(input, get("/api/survey-submissions/" + saved.path("id").asString()).path("answers"));
        assertTrue(get("/api/workout-sessions/current").path("session").isNull());
    }

    @Test
    @DisplayName("US-02 초안은 5단계 안내를 제공하고 게임 시작 전 상태를 유지")
    void draftProvidesOrderedInstructionsWithoutStarting() {
        JsonNode draft = generatedCurriculum();
        assertEquals("draft", draft.path("status").asString());
        JsonNode stages = draft.path("stages");
        List<String> names = List.of("광석 채굴", "광석 쪼개기", "광석 세척", "광석 가공", "보석 연마");
        assertEquals(names.size(), stages.size());
        for (int index = 0; index < names.size(); index++) {
            JsonNode stage = stages.get(index);
            assertEquals(names.get(index), stage.path("stage_name").asString());
            assertFalse(stage.path("exercise_name").asString("").isBlank());
            assertTrue(stage.path("target_repetitions").isIntegralNumber());
            assertFalse(stage.path("pace_instruction").asString("").isBlank());
            assertFalse(stage.path("internal_focus_instruction").asString("").isBlank());
        }
        assertTrue(get("/api/workout-sessions/current").path("session").isNull());
    }

    @Test
    @DisplayName("US-03 동일한 시작 요청을 재전송해도 진행 상태를 초기화하지 않음")
    void repeatedStartPreservesProgress() {
        JsonNode draft = generatedCurriculum();
        String curriculumId = draft.path("id").asString();
        JsonNode confirmed = post("/api/curricula/" + curriculumId + "/confirmations",
                Map.of("expected_version", draft.path("version")), 200);
        assertEquals("confirmed", confirmed.path("status").asString());
        String key = UUID.randomUUID().toString();
        var start = Map.of("curriculum_id", curriculumId, "expected_curriculum_version", confirmed.path("version"));
        JsonNode session = request(A, HttpMethod.POST, "/api/workout-sessions", start, key, 201);
        assertEquals(1, session.path("current_stage_index").asInt(-1));
        assertEquals(0, session.path("current_repetitions").asInt(-1));
        String path = "/api/workout-sessions/" + session.path("id").asString();
        JsonNode progressed = post(path + "/repetitions", Map.of("stage_index", 1,
                "expected_version", session.path("version"), "event_id", UUID.randomUUID().toString()), 200).path("session");
        assertEquals(2, progressed.path("current_stage_index").asInt(-1));
        JsonNode retry = request(A, HttpMethod.POST, "/api/workout-sessions", start, key, 201);
        assertEquals(session.path("id"), retry.path("id"));
        assertEquals(progressed, get(path));
        assertEquals(progressed.path("id"), get("/api/workout-sessions/current").path("session").path("id"));
    }

    @Test
    @DisplayName("US-04 다른 사용자가 초안을 반려하거나 재생성을 요청할 수 없음")
    void foreignRegenerationLeavesDraftUntouched() {
        JsonNode draft = generatedCurriculum();
        String path = "/api/curricula/" + draft.path("id").asString();
        request(B, HttpMethod.POST, path + "/regenerations", Map.of("expected_version", draft.path("version")),
                UUID.randomUUID().toString(), 404);
        assertEquals(draft, get(path));
        assertTrue(java.util.Objects.requireNonNull(worker.generation("poll", workerId, 300, Map.of()).block()).isNull());
    }

    @Test
    @DisplayName("US-05 완료 후 추가 운동 신호가 결과와 단계를 바꾸지 않음")
    void completionIsFinal() {
        JsonNode completed = completedWorkout();
        String path = "/api/workout-sessions/" + completed.path("id").asString();
        JsonNode result = get(path + "/result");
        post(path + "/repetitions", Map.of("stage_index", 5, "expected_version", completed.path("version"),
                "event_id", UUID.randomUUID().toString()), 409);
        assertEquals(completed, get(path));
        assertEquals(result, get(path + "/result"));
    }

    @Test
    @DisplayName("US-08 진행 중에는 일시정지 없이 포기할 수 없음")
    void directAbandonLeavesActiveWorkoutUnchanged() {
        JsonNode draft = generatedCurriculum();
        String curriculumId = draft.path("id").asString();
        JsonNode confirmed = post("/api/curricula/" + curriculumId + "/confirmations",
                Map.of("expected_version", draft.path("version")), 200);
        JsonNode session = post("/api/workout-sessions",
                Map.of("curriculum_id", curriculumId, "expected_curriculum_version", confirmed.path("version")), 201);
        String path = "/api/workout-sessions/" + session.path("id").asString();
        post(path + "/abandon", Map.of("expected_version", session.path("version")), 409);
        assertEquals(session, get(path));
    }

    @Test
    @DisplayName("US-09 첫 요약 생성 실패 후에도 저장된 설문과 피드백 완료 상태 유지")
    void failedFirstSummaryPreservesFeedback() {
        JsonNode completed = completedWorkout();
        String path = "/api/workout-sessions/" + completed.path("id").asString();
        JsonNode saved = post(path + "/feedback",
                Map.of("soreness_body_parts", List.of("없음"), "difficulty", 3, "enjoyment", 3), 201);
        JsonNode next = worker.generation("poll", workerId, 300, Map.of()).block();
        assertEquals("curriculum", next.path("kind").asString());
        JsonNode summary = worker.generation("poll", workerId, 300, Map.of()).block();
        assertEquals("summary", summary.path("kind").asString());
        worker.generation("fail", workerId, 300, Map.of("request_id", summary.path("request_id"),
                "lease_token", summary.path("lease_token"), "kind", "summary", "code", "LLM_UNAVAILABLE")).block();

        assertEquals("failed", get("/api/workout-tendency-generation-requests/"
                + summary.path("request_id").asString()).path("status").asString());
        assertEquals(saved.path("feedback"), get(path + "/feedback").path("feedback"));
        assertEquals("submitted", get(path).path("feedback_status").asString());
        assertTrue(get("/api/me/workout-tendency").path("summary").isNull());
    }

    @Test
    @DisplayName("US-10 기록이 없으면 결과 목록이 비고 연속 운동일은 0")
    void emptyWorkoutHistory() {
        JsonNode items = get("/api/me/workout-records").path("items");
        assertTrue(items.isArray());
        assertTrue(items.isEmpty());
        assertEquals(0, get("/api/me/workout-stats").path("current_streak_days").asInt(-1));
    }

    @Test
    @DisplayName("US-07 누락·허용 범위 밖 입력은 필드 오류를 표시하고 설문과 생성 요청을 저장하지 않음")
    void invalidFeedbackDoesNotChangeCompletedGame() {
        JsonNode completed = completedWorkout();
        String path = "/api/workout-sessions/" + completed.path("id").asString();
        var valid = mapper.createObjectNode().put("difficulty", 3).put("enjoyment", 3);
        valid.putArray("soreness_body_parts").add("없음");

        for (String field : List.of("soreness_body_parts", "difficulty", "enjoyment")) {
            var missing = valid.deepCopy();
            missing.remove(field);
            assertInvalidFeedback(path, completed, field, missing);
        }
        for (String value : List.of("[]", "[\"허리\",\"허리\"]", "[\"미등록 부위\"]", "[\"없음\",\"허리\"]")) {
            var invalid = valid.deepCopy();
            invalid.set("soreness_body_parts", mapper.readTree(value));
            assertInvalidFeedback(path, completed, "soreness_body_parts", invalid);
        }
        for (String field : List.of("difficulty", "enjoyment")) {
            for (String value : List.of("0", "6", "2.5", "\"3\"")) {
                var invalid = valid.deepCopy();
                invalid.set(field, mapper.readTree(value));
                assertInvalidFeedback(path, completed, field, invalid);
            }
        }
    }

    private void assertInvalidFeedback(String path, JsonNode completed, String field, JsonNode input) {
        JsonNode rejected = post(path + "/feedback", input, 400);
        assertEquals(field, rejected.path("field_errors").path(0).path("field").asString());
        assertTrue(get(path + "/feedback").path("feedback").isNull());
        assertEquals(completed, get(path));
        JsonNode job = worker.generation("poll", workerId, 300, Map.of()).block();
        assertNotNull(job);
        assertTrue(job.isNull());
    }

    @Test
    @DisplayName("US-07 통증 없음·난이도 3·재미 3을 해당 게임에 저장")
    void feedbackIsSavedForCompletedGame() {
        JsonNode completed = completedWorkout();
        String path = "/api/workout-sessions/" + completed.path("id").asString();
        JsonNode saved = post(path + "/feedback",
                Map.of("soreness_body_parts", List.of("없음"), "difficulty", 3, "enjoyment", 3), 201);
        JsonNode feedback = get(path + "/feedback").path("feedback");
        assertEquals(saved.path("feedback"), feedback);
        assertEquals(completed.path("id"), feedback.path("session_id"));
        assertEquals(mapper.readTree("[\"없음\"]"), feedback.path("soreness_body_parts"));
        assertEquals(3, feedback.path("difficulty").asInt(-1));
        assertEquals(3, feedback.path("enjoyment").asInt(-1));
        assertEquals("submitted", get(path).path("feedback_status").asString());
        assertTrue(saved.path("safety_notice").isNull() || saved.path("safety_notice").isMissingNode());
    }
}
