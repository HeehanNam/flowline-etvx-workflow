# 임베디드 C/C++ 동료 검토 실증

합성 코드와 미리 작성한 분석 결과를 **실제 Flowline 실행 도메인 API**에 등록하여 반려, 재작업, 검증, 사람 승인, 후속 업무 활성화를 확인합니다. 컴파일러·정적 분석기·AI 모델·실제 단위시험을 실행하지 않으며 외부 통신도 하지 않습니다.

저장소 루트에서 실행합니다.

```sh
node examples/embedded-review/run-demo.cjs
```

전체 실행 JSON이 필요하면 표준 출력을 원하는 파일로 저장합니다.

```sh
node examples/embedded-review/run-demo.cjs --json > embedded-review-demo-run.json
```

스크립트는 다음 결과를 assertion으로 확인합니다.

1. v1 기준선을 수동 업무에서 발행하고 코드 검토 attempt를 시작합니다.
2. 정적 분석 원본 지적과 AI 후보, 경계값 실패, 사람 판정을 등록합니다. 실패를 무시한 승인을 차단합니다.
3. 검토자가 반려하고 이전 기록을 보존합니다. 이미 소비한 기준선의 단독 Reset은 거부합니다.
4. 후속 업무를 포함하여 Reset한 뒤 v2 기준선을 발행하고 새 attempt를 시작합니다.
5. 수정된 코드와 성공 모의 결과, 이전 지적에 대한 사람의 수정 확인을 연결합니다.
6. 현재 증거에 대한 검증과 인간 승인이 모두 충족되면 검토를 완료하고 단위시험 업무를 ready로 엽니다. 단위시험을 수행했다고 기록하지 않습니다.

`workflow-definition.json`은 ETVX와 실행 계약입니다. `review-input-v1.json` 및 `review-input-v2.json`은 고정된 검토 입력입니다. `fixtures/results`에는 형식이 맞는 정적 분석·경계값·AI 출력 JSON이 있고, `human-dispositions-v*.json`에는 별도의 인간 판정이 있습니다. `artifacts.json`의 파일 해시는 원본 bytes를 기준으로 합니다.

예제의 과거 실행 ID와 시각을 그대로 신뢰하지 않습니다. 스크립트가 현재 엔진에서 새 attempt, 완료 토큰, 진입 검사, receipt binding, 검증 및 승인 대상 digest를 생성합니다. 승인자는 작성자와 다른 `demo-reviewer`로 지정하며 모든 결과는 demonstration으로 남습니다.

이 예제는 개발보증이나 특정 코딩 표준의 준수를 입증하지 않습니다. 실제 분석기 연동과 인증·권한·원자적 승인 집행은 별도 운영 단계입니다.
