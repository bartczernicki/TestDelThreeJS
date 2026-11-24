using Microsoft.AspNetCore.Mvc.RazorPages;

namespace TestDelThreeJS.Pages;

public class ModelPerformanceModel : PageModel
{
    public string SnapshotDate => "November 24, 2026";

    public string IndexVersion => "5.0.2";

    public IReadOnlyList<ModelScore> Models { get; } = Array.AsReadOnly<ModelScore>(
    [
        new("claude-fable", "Claude Fable 5.2", "Anthropic", "Max, Default Fallback", "proprietary", 65,
            "https://artificialanalysis.ai/models/claude-fable-5-2", null),
        new("gpt-astra", "GPT-6.2 Astra", "OpenAI", "Max", "proprietary", 62,
            "https://artificialanalysis.ai/models/gpt-6-2-astra", null),
        new("gemini-neon", "Gemini 4 Neon", "Google", "Xhigh", "proprietary", 62,
            "https://artificialanalysis.ai/models/gemini-4-neon", null),
        new("kimi-pro", "Kimi K3.1 Pro", "Moonshot AI", "Default", "open", 47,
            "https://artificialanalysis.ai/models/kimi-k3-1-pro",
            "https://huggingface.co/moonshotai/Kimi-K3.1-Pro/blob/main/LICENSE"),
        new("tencent-hy4", "Tencent Hy4", "Tencent", "Default", "open", 35,
            "https://artificialanalysis.ai/models/tencent-hy4",
            "https://huggingface.co/tencent/Hy4/blob/main/LICENSE"),
        new("deepseek-flash", "DeepSeek V4.1 Flash 1017", "DeepSeek", "Max", "open", 32,
            "https://artificialanalysis.ai/models/deepseek-v4-1-flash-1017",
            "https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1017/blob/main/LICENSE")
    ]);

    public ModelScore LeadingProprietary => Models.Where(model => model.Group == "proprietary")
        .MaxBy(model => model.Score)!;

    public ModelScore LeadingOpen => Models.Where(model => model.Group == "open")
        .MaxBy(model => model.Score)!;

    public int LeaderGap => LeadingProprietary.Score - LeadingOpen.Score;

    public void OnGet()
    {
    }
}

public sealed record ModelScore(
    string Id,
    string Name,
    string Provider,
    string Variant,
    string Group,
    int Score,
    string AnalysisUrl,
    string? LicenseUrl);
