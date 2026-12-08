package tungtungball.healthmithbackend.raid;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import reactor.core.publisher.Mono;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tungtungball.healthmithbackend.config.error.ApiException;
import tungtungball.healthmithbackend.repository.r2dbc.UserDatabase;
import java.util.*;

/**
 * 룬 캐스터 토벌 전투. 판정(룬 인식·보석 차감·피해·승패)은 DB 함수 public.raid_command/raid_query가 한다.
 * 이 컨트롤러는 검증된 사용자 문맥으로 함수를 호출하고 오류 코드를 HTTP 상태로 바꾸기만 한다.
 */
@RestController
@RequestMapping("/api/v2/raid")
@ConditionalOnProperty(name="app.persistence.mode",havingValue="r2dbc",matchIfMissing=true)
public class RaidController {
    private static final Set<String> COMMANDS=Set.of("start","cast","end");
    private static final Set<String> QUERIES=Set.of("state","battle");
    private final UserDatabase db; private final JsonMapper mapper;
    public RaidController(UserDatabase db, JsonMapper mapper) {this.db=db;this.mapper=mapper;}

    @PostMapping("/{operation}")
    public Mono<JsonNode> command(@PathVariable String operation, @RequestParam(required=false) String id,
            @RequestHeader(value="Idempotency-Key",required=false) String key, @RequestBody JsonNode body) {
        return Mono.defer(() -> {
            if(!COMMANDS.contains(operation))throw error("INVALID_INPUT");
            var values=new HashMap<String,Object>();values.put("op",operation);values.put("id",id==null?null:uuid(id));values.put("key",uuid(key));values.put("body",body.toString());
            return db.withUser(() -> db.function("SELECT public.raid_command(:op,:id,:key,CAST(:body AS jsonb))::text AS result",values)).map(mapper::readTree).map(this::checked);
        });
    }

    @GetMapping("/{operation}")
    public Mono<JsonNode> query(@PathVariable String operation, @RequestParam(required=false) String id) {
        return Mono.defer(() -> {
            if(!QUERIES.contains(operation))throw error("INVALID_INPUT");
            var values=new HashMap<String,Object>();values.put("op",operation);values.put("id",id==null?null:uuid(id));
            return db.withUser(() -> db.function("SELECT public.raid_query(:op,:id)::text AS result",values)).map(mapper::readTree).map(this::checked);
        });
    }

    private UUID uuid(String value) {try {var id=UUID.fromString(value);if(!id.toString().equalsIgnoreCase(value))throw new IllegalArgumentException();return id;}catch(RuntimeException e){throw error("INVALID_INPUT");}}
    private JsonNode checked(JsonNode node) {if(node.isObject()&&node.hasNonNull("error"))throw error(node.path("error").asString());return node;}
    private ApiException error(String code) {
        return new ApiException(switch(code){
            case "UNAUTHORIZED"->HttpStatus.UNAUTHORIZED;
            case "NOT_FOUND"->HttpStatus.NOT_FOUND;
            case "IDEMPOTENCY_CONFLICT","ACTIVE_BATTLE","INVALID_STATE","NO_GEMS","COOLDOWN_ACTIVE"->HttpStatus.CONFLICT;
            default->HttpStatus.BAD_REQUEST;},code,"요청 상태를 다시 확인해 주세요.",List.of());
    }
}
