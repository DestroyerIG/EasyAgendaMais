"""Gera a fonte de ícones Material Symbols reduzida só aos ícones que o site usa.

A fonte completa do pacote `material-symbols` tem ~4 MB (todos os ~3.800 ícones e quatro
eixos variáveis). No celular isso atrasava o carregamento da página em vários segundos.

O que este script faz:
  1. Procura em src/ todo texto entre aspas que seja nome de um ícone Material Symbols.
     Isso pega tanto <Icon name="home" /> quanto nomes guardados em listas (icone: 'home').
  2. Fixa os eixos que o CSS nunca muda (peso 400, grau 0, tamanho óptico 24) e mantém só
     o eixo FILL, usado pela classe `.fill`.
  3. Mantém só as ligaduras dos ícones encontrados e grava
     src/assets/fonts/material-symbols-subset.woff2 e a lista em material-symbols-subset.json.

Rode de novo sempre que usar um ícone novo:
    python scripts/subset-icons.py
(precisa de: pip install fonttools brotli). O teste src/components/ui/__tests__/iconSubset.test.ts
falha se algum ícone usado no código ficar de fora da fonte.
"""

import json
import re
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.subset import Options, Subsetter
from fontTools.varLib.instancer import instantiateVariableFont

RAIZ = Path(__file__).resolve().parent.parent
PACOTE = RAIZ / "node_modules" / "material-symbols"
SAIDA_FONTE = RAIZ / "src" / "assets" / "fonts" / "material-symbols-subset.woff2"
SAIDA_LISTA = RAIZ / "src" / "assets" / "fonts" / "material-symbols-subset.json"

# Ícones que não aparecem como texto literal no código, mas precisam existir na fonte.
EXTRAS: set[str] = set()


def nomes_validos(fonte: TTFont) -> set[str]:
    """Nomes de todas as ligaduras da fonte (a lista index.d.ts do pacote é incompleta)."""
    glifo_para_char = {g: chr(c) for c, g in fonte.getBestCmap().items()}
    nomes = set()
    for lookup in fonte["GSUB"].table.LookupList.Lookup:
        for sub in lookup.SubTable:
            real = sub.ExtSubTable if lookup.LookupType == 7 else sub
            for primeiro, ligs in getattr(real, "ligatures", {}).items():
                for lig in ligs:
                    nomes.add("".join(glifo_para_char.get(g, "?") for g in [primeiro, *lig.Component]))
    return nomes


def nomes_usados(validos: set[str]) -> set[str]:
    literal = re.compile(r"""['"`]([a-z0-9_]+)['"`]""")
    usados = set(EXTRAS)
    for arquivo in (RAIZ / "src").rglob("*"):
        if arquivo.suffix not in {".ts", ".tsx"} or "__tests__" in arquivo.parts:
            continue
        for nome in literal.findall(arquivo.read_text(encoding="utf-8")):
            if nome in validos:
                usados.add(nome)
    return usados


def podar_ligaduras(fonte: TTFont, manter: set[str]) -> None:
    """Remove das tabelas de ligadura todo ícone que não está em `manter`."""
    glifo_para_char = {g: chr(c) for c, g in fonte.getBestCmap().items()}
    for lookup in fonte["GSUB"].table.LookupList.Lookup:
        for sub in lookup.SubTable:
            real = sub.ExtSubTable if lookup.LookupType == 7 else sub
            if not hasattr(real, "ligatures"):
                continue
            for primeiro, ligs in list(real.ligatures.items()):
                filtradas = []
                for lig in ligs:
                    glifos = [primeiro, *lig.Component]
                    palavra = "".join(glifo_para_char.get(g, "\0") for g in glifos)
                    if palavra in manter:
                        filtradas.append(lig)
                if filtradas:
                    real.ligatures[primeiro] = filtradas
                else:
                    del real.ligatures[primeiro]


def main() -> None:
    fonte = TTFont(PACOTE / "material-symbols-outlined.woff2")
    usados = nomes_usados(nomes_validos(fonte))
    fonte = instantiateVariableFont(fonte, {"wght": 400, "GRAD": 0, "opsz": 24})
    podar_ligaduras(fonte, usados)
    # Glifos sem variação (ex.: as versões ".fill") ficam fora do gvar e quebram o subset.
    gvar = fonte["gvar"]
    gvar.variations = {g: gvar.variations.get(g, []) for g in fonte.getGlyphOrder()}

    opcoes = Options()
    opcoes.flavor = "woff2"
    opcoes.layout_features = ["*"]
    opcoes.name_IDs = ["*"]
    opcoes.notdef_outline = True
    subsetter = Subsetter(options=opcoes)
    caracteres = "".join(sorted(set("".join(usados)))) + " "
    # As versões preenchidas (".fill", trocadas quando FILL=1) não entram sozinhas no subset.
    existentes = set(fonte.getGlyphOrder())
    preenchidos = [f"{n}.fill" for n in usados if f"{n}.fill" in existentes]
    subsetter.populate(text=caracteres, glyphs=preenchidos)
    subsetter.subset(fonte)

    SAIDA_FONTE.parent.mkdir(parents=True, exist_ok=True)
    fonte.flavor = "woff2"
    fonte.save(SAIDA_FONTE)
    SAIDA_LISTA.write_text(json.dumps(sorted(usados), indent=0) + "\n", encoding="utf-8")
    print(f"{len(usados)} ícones -> {SAIDA_FONTE.name} ({SAIDA_FONTE.stat().st_size / 1024:.1f} KiB)")


if __name__ == "__main__":
    main()
