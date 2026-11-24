using Microsoft.AspNetCore.Mvc.RazorPages;

namespace TestDelThreeJS.Pages;

public class DecisionIntelligenceModel : PageModel
{
    public string SourceUrl => "https://www.decisionintelligencebook.ai/chapters/1a-introducing-the-decision-intelligence-framework.html";

    // This is the shared editorial copy used by the canvas and the HTML outline.
    public IReadOnlyList<FrameworkStage> Stages { get; } = Array.AsReadOnly<FrameworkStage>(
    [
        new("framing", "Decision Framing",
            "Define the question and consider different perspectives.", "Explore perspectives"),
        new("intelligence", "Gathering Intelligence",
            "Bring together evidence, context, and expertise.", "Find relevant context"),
        new("execution", "Decision Execution",
            "Use intuition, decision rules, or quantitative methods to choose and act.", "Support reasoning"),
        new("communication", "Decision Communication",
            "Explain the choice, rationale, and intended effects.", "Tailor explanations"),
        new("assurance", "Decision Assurance",
            "Check readiness, follow-through, and outcomes. Learn and refine.", "Review evidence")
    ]);

    public void OnGet()
    {
    }
}

public sealed record FrameworkStage(string Id, string Title, string Caption, string AiSupport);
