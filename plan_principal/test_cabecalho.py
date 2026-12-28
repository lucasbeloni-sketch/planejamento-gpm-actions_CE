"""Cabecalho do COMPILADO.csv: sempre na linha 1, nunca no meio dos dados.

Rodar: python -m unittest discover -s plan_principal
"""
import unittest
from unittest import mock

import compilador_planilha_principal_CE as c

CSV_ORIGEM = "DATA;INICIO;EQUIPE\n02/07/2026;08:00;B\n01/07/2026;08:00;A\n"


class TestCabecalho(unittest.TestCase):
    def compilar(self, atual, origem=CSV_ORIGEM):
        """Roda main() com Drive/Sheets falsos; `atual` = COMPILADO.csv existente (None = nao existe)."""
        enviado = {}

        def media(corpo, **_):
            enviado["csv"] = corpo.read().decode("utf-8-sig")

        with mock.patch.multiple(
            c,
            get_services=lambda: (mock.MagicMock(), mock.MagicMock()),
            list_csv_files_in_folder=lambda *_: [{"id": "origem", "name": "JZN.csv"}],
            download_csv_content=lambda _, fid: origem if fid == "origem" else atual,
            find_existing_file_in_folder=lambda *_: None if atual is None else "atual",
            get_source_spreadsheet_ids=lambda *_: ["u1"],
            collect_source_sheets_data=lambda *_: [["03/07/2026", "08:00", "C"]],
            execute_with_retries=lambda *_, **__: {},
            write_execution_timestamp=lambda *_: None,
            MediaIoBaseUpload=media,
        ):
            c.main()
        return enviado["csv"].splitlines()

    def conferir(self, linhas, cabecalho="DATA;INICIO;EQUIPE"):
        self.assertEqual(linhas[0], cabecalho)
        self.assertEqual([l[:10] for l in linhas[1:]], ["01/07/2026", "02/07/2026", "03/07/2026"])

    def test_arquivo_nao_existe(self):
        self.conferir(self.compilar(None))

    def test_preserva_cabecalho_atual(self):
        self.conferir(self.compilar("DATA;INICIO;TIME\n01/01/2026;1;X\n"), "DATA;INICIO;TIME")

    def test_arquivo_atual_sem_cabecalho_se_conserta(self):
        self.conferir(self.compilar("01/07/2026;08:00;A\nDATA;INICIO;EQUIPE\n"))

    def test_cabecalho_atual_corrompido_usa_o_da_origem(self):
        self.conferir(self.compilar("DATA;INICIO\tEQUIPE\n01/07/2026;08:00;A\n"))
        self.conferir(self.compilar('"DATA;INICIO";EQUIPE\n01/07/2026;08:00;A\n'))

    def test_nome_de_coluna_sem_quebra_nem_espaco_sobrando(self):
        sujo = 'DATA;"INICIO \nREAL?";  EQUIPE   X \n01/07/2026;08:00;A\n02/07/2026;08:00;B\n'
        for atual in (None, sujo):
            self.conferir(self.compilar(atual, origem=sujo), "DATA;INICIO REAL?;EQUIPE X")

    def test_sem_cabecalho_em_lugar_nenhum_nao_grava(self):
        with self.assertRaises(RuntimeError):
            self.compilar(None, origem="01/07/2026;08:00;A\n")


if __name__ == "__main__":
    unittest.main()
