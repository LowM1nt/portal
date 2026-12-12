using System.Net;
using System.Text.Json;
using Microsoft.Extensions.Logging.Abstractions;
using Portal.Api.Workspaces;

namespace Portal.Api.Tests;

public class EnviadorDeEmailResendTests
{
    private sealed class CapturaHandler : HttpMessageHandler
    {
        public HttpRequestMessage? Ultimo { get; private set; }
        public string? Corpo { get; private set; }
        public Func<HttpRequestMessage, HttpResponseMessage> Responder { get; set; } =
            _ => new HttpResponseMessage(HttpStatusCode.OK);

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Ultimo = request;
            Corpo = request.Content is not null ? await request.Content.ReadAsStringAsync(ct) : null;
            return Responder(request);
        }
    }

    [Fact]
    public async Task Envia_convite_com_html_escapado_e_bearer_header()
    {
        var handler = new CapturaHandler();
        using var http = new HttpClient(handler);
        var enviador = new EnviadorDeEmailResend(http, "re_chave_teste", "Releasy <convites@releasy.dev>", NullLogger<EnviadorDeEmailResend>.Instance);

        await enviador.EnviarConviteAsync("ana@exemplo.com", "Time <script>alert(1)</script>", "https://m1nt-portal.pages.dev/convite#token=abc", CancellationToken.None);

        Assert.NotNull(handler.Ultimo);
        Assert.Equal(EnviadorDeEmailResend.Endpoint, handler.Ultimo!.RequestUri);
        Assert.Equal("Bearer", handler.Ultimo.Headers.Authorization?.Scheme);
        Assert.Equal("re_chave_teste", handler.Ultimo.Headers.Authorization?.Parameter);

        var doc = JsonDocument.Parse(handler.Corpo!).RootElement;
        var html = doc.GetProperty("html").GetString()!;
        Assert.DoesNotContain("<script>", html);
        Assert.Contains("&lt;script&gt;", html);
        Assert.Contains("https://m1nt-portal.pages.dev/convite#token=abc", html);
    }

    [Fact]
    public async Task Falha_http_ou_rede_nao_derruba_o_fluxo()
    {
        var handler = new CapturaHandler { Responder = _ => new HttpResponseMessage(HttpStatusCode.ServiceUnavailable) };
        using var http = new HttpClient(handler);
        var enviador = new EnviadorDeEmailResend(http, "re_chave_teste", "Releasy <convites@releasy.dev>", NullLogger<EnviadorDeEmailResend>.Instance);

        await enviador.EnviarConviteAsync("ana@exemplo.com", "Time", "https://m1nt-portal.pages.dev/convite#token=abc", CancellationToken.None);
    }
}
