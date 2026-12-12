using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace Portal.Api.Tests;

/// <summary>Edição (PUT) e exclusão (DELETE) de bugs com isolamento por workspace.</summary>
[Collection("postgres")]
public class BugsEditarEApagarTests
{
    private readonly PostgresFixture _pg;

    public BugsEditarEApagarTests(PostgresFixture pg) => _pg = pg;

    private async Task<ApiFactory> NovaApiAsync()
    {
        var api = new ApiFactory("Testing", await _pg.NovoBancoAsync());
        await api.MigrarAsync();
        return api;
    }

    private static async Task<Guid> CriarWorkspace(ApiFactory api, Guid usuario, string nome)
    {
        using var c = api.ClienteCom(usuario);
        using var r = await c.PostAsJsonAsync("/api/workspaces", new { nome });
        return (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
    }

    private static async Task<Guid> CriarBug(HttpClient c, string titulo = "Botão travado")
    {
        using var r = await c.PostAsJsonAsync("/api/bugs", new
        {
            titulo,
            relato = "Ao clicar não responde",
            passos = "1. Abrir tela",
            esperado = "Salvar",
            obtido = "Nada",
            severidade = "media",
            origem = "manual",
        });
        Assert.Equal(HttpStatusCode.Created, r.StatusCode);
        return (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
    }

    [Fact]
    public async Task Editar_e_apagar_bug_funciona_e_isola_por_workspace()
    {
        await using var api = await NovaApiAsync();
        var ana = Guid.NewGuid();
        var beto = Guid.NewGuid();
        var wsAna = await CriarWorkspace(api, ana, "Ana");
        var wsBeto = await CriarWorkspace(api, beto, "Beto");
        using var cAna = api.ClienteCom(ana, workspace: wsAna);
        using var cBeto = api.ClienteCom(beto, workspace: wsBeto);
        var id = await CriarBug(cAna);

        // IDOR: outro workspace recebe 404 no PUT e no DELETE
        using (var r = await cBeto.PutAsJsonAsync($"/api/bugs/{id}", new { titulo = "Hack", severidade = "alta" }))
            Assert.Equal(HttpStatusCode.NotFound, r.StatusCode);
        using (var r = await cBeto.DeleteAsync($"/api/bugs/{id}"))
            Assert.Equal(HttpStatusCode.NotFound, r.StatusCode);

        // Validação 400
        using (var r = await cAna.PutAsJsonAsync($"/api/bugs/{id}", new { titulo = "   ", severidade = "alta" }))
            Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);

        // Edição válida
        using (var r = await cAna.PutAsJsonAsync($"/api/bugs/{id}", new
        {
            titulo = "Botão travado no Safari",
            relato = "Travou na versão 18",
            passos = "1. Abrir\n2. Clicar",
            esperado = "Abrir modal",
            obtido = "Congela",
            severidade = "critica",
        }))
        {
            Assert.Equal(HttpStatusCode.OK, r.StatusCode);
            var body = await r.Content.ReadFromJsonAsync<JsonElement>();
            Assert.Equal("Botão travado no Safari", body.GetProperty("titulo").GetString());
            Assert.Equal("critica", body.GetProperty("severidade").GetString());
            Assert.Equal("manual", body.GetProperty("origem").GetString());
        }

        // Exclusão válida
        using (var r = await cAna.DeleteAsync($"/api/bugs/{id}"))
            Assert.Equal(HttpStatusCode.NoContent, r.StatusCode);
        using (var r = await cAna.GetAsync($"/api/bugs/{id}"))
            Assert.Equal(HttpStatusCode.NotFound, r.StatusCode);
    }
}
