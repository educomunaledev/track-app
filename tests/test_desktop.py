from track import desktop


def test_mutex_por_pasta_de_dados(monkeypatch, tmp_path):
    monkeypatch.delenv("TRACK_HOME", raising=False)
    assert desktop.mutex_name() == desktop.MUTEX_NAME
    monkeypatch.setenv("TRACK_HOME", str(tmp_path / "a"))
    a = desktop.mutex_name()
    monkeypatch.setenv("TRACK_HOME", str(tmp_path / "b"))
    b = desktop.mutex_name()
    assert a != b and a.startswith(desktop.MUTEX_NAME)
