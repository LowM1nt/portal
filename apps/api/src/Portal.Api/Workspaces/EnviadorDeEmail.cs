using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;

namespace Portal.Api.Workspaces;

public interface IEnviadorDeEmail
{
    Task EnviarConviteAsync(string para, string nomeDoWorkspace, string link, CancellationToken ct);
}

/// <summary>Não envia nada (sem provedor configurado). O dono copia o link devolvido pela API.</summary>
public sealed class EnviadorDeEmailNulo : IEnviadorDeEmail
{
    public Task EnviarConviteAsync(string para, string nomeDoWorkspace, string link, CancellationToken ct) => Task.CompletedTask;
}

/// <summary>
/// Envia o convite pela API do Resend quando <c>Email:ResendApiKey</c> e <c>Email:Remetente</c> estão configurados.
/// Falha de envio nunca derruba a criação do convite (o dono ainda recebe o link para copiar) e a chave nunca vai pro log.
/// </summary>
public sealed class EnviadorDeEmailResend : IEnviadorDeEmail
{
    public static readonly Uri Endpoint = new("https://api.resend.com/emails");

    private readonly HttpClient _http;
    private readonly string _apiKey;
    private readonly string _remetente;
    private readonly ILogger<EnviadorDeEmailResend> _log;

    public EnviadorDeEmailResend(HttpClient http, string apiKey, string remetente, ILogger<EnviadorDeEmailResend> log)
    {
        _http = http;
        _apiKey = apiKey;
        _remetente = remetente;
        _log = log;
    }

    public async Task EnviarConviteAsync(string para, string nomeDoWorkspace, string link, CancellationToken ct)
    {
        var nomeSeguro = WebUtility.HtmlEncode(nomeDoWorkspace);
        var linkSeguro = WebUtility.HtmlEncode(link);
        using var req = new HttpRequestMessage(HttpMethod.Post, Endpoint);
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _apiKey);
        req.Content = JsonContent.Create(new
        {
            from = _remetente,
            to = new[] { para },
            subject = $"Convite para o workspace {nomeDoWorkspace} no Releasy",
            html = $"<p>Você recebeu um convite para entrar no workspace <strong>{nomeSeguro}</strong> no Releasy.</p>"
                 + $"<p><a href=\"{linkSeguro}\">Aceitar convite</a></p>"
                 + "<p>Se você não esperava este e-mail, pode ignorá-lo com segurança.</p>",
        });

        try
        {
            using var res = await _http.SendAsync(req, ct);
            if (!res.IsSuccessStatusCode)
                _log.LogWarning("Envio de convite via Resend retornou HTTP {Status}.", (int)res.StatusCode);
        }
        catch (Exception e) when (!ct.IsCancellationRequested)
        {
            // Só o tipo da exceção vai para o log (nunca headers/chave).
            _log.LogWarning("Falha ao enviar convite via Resend: {Tipo}", e.GetType().Name);
        }
    }
}
