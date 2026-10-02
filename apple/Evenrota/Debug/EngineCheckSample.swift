#if DEBUG
// A tiny invented Department for the debug engine check (plan 204): no real
// names, written as the engine's own JSON. The DMC fixture is never in the app.
import Foundation

enum EngineCheckSample {
    /// A GenerateInput: 3 consultants and 4 juniors, 2 Slots, November 2026.
    static let generateInput = Data(#"""
    {"month":"2026-11","department":{"id":"check","name":"Engine check","weekendDays":[5,6],"trainingYearStartMonth":10,
    "grades":[{"id":"consultant","name":"Consultant","isResident":false},{"id":"junior","name":"Junior Resident","isResident":true}],
    "units":[],
    "doctors":[{"id":"c1","name":"Consultant One","gradeId":"consultant"},{"id":"c2","name":"Consultant Two","gradeId":"consultant"},
    {"id":"c3","name":"Consultant Three","gradeId":"consultant"},{"id":"j1","name":"Junior One","gradeId":"junior"},
    {"id":"j2","name":"Junior Two","gradeId":"junior"},{"id":"j3","name":"Junior Three","gradeId":"junior"},
    {"id":"j4","name":"Junior Four","gradeId":"junior"}],
    "attachments":[],
    "slots":[{"id":"cons","name":"Consultant","gradeIds":["consultant"],"hours":{"weekday":{"start":"07:00","hours":24}}},
    {"id":"ward","name":"Junior Ward","gradeIds":["junior"],"hours":{"weekday":{"start":"07:00","hours":24}}}],
    "holidays":[],
    "rules":{"orDay":{"strength":"strict","weight":1000},"academicDay":{"strength":"strict","weight":400},
    "academicPostCall":{"strength":"strict","weight":400},"nightFloatBlock":{"strength":"strict","weight":300},
    "nightFloatRest":{"strength":"strict","weight":300},"minRest":{"strength":"strict","weight":300,"hours":8},
    "callGap":{"strength":"strict","weight":200,"minDays":3},"maxCallsPerMonth":{"strength":"strict","weight":150},
    "maxWeekendsPerMonth":{"strength":"strict","weight":150},"clinicPostCall":{"strength":"strict","weight":10,"parts":["pm"]},
    "maxContinuousHours":{"hours":30},"fairness":{"strength":"soft","carryOver":false,"total":10,"weekend":15,"holiday":15},
    "balance":{"strength":"soft","weight":5},"preferences":{"strength":"soft","weight":8},"weekendBlock":{"strength":"soft","weight":6},
    "fallbackGrade":{"strength":"soft","weight":20},"holidayEquity":{"strength":"soft","weight":10},
    "weeklyHours":{"strength":"off","weight":1,"maxAverage":80,"windowDays":28},"spacing":{"strength":"off","weight":2,"preferredGapDays":4}}}}
    """#.utf8)

    /// Its Department alone, for checkDepartment.
    static var department: Data {
        let object = try? JSONSerialization.jsonObject(with: generateInput) as? [String: Any]
        return (try? JSONSerialization.data(withJSONObject: object?["department"] ?? [:])) ?? Data("{}".utf8)
    }
}
#endif
