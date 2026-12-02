#!/usr/bin/env python3
"""Fetch index, foreign-exchange and U.S. Treasury data for the market pages."""

import csv
import datetime as dt
import io
import json
import math
import os
import re
import time
import urllib.parse
import urllib.request
from zoneinfo import ZoneInfo


BASE_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_FILE = os.path.join(BASE_DIR, "webapp", "market_data.json")
YAHOO_CHART = "https://query1.finance.yahoo.com/v8/finance/chart/{}?interval={}&range={}"
TREASURY_CSV = "https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/{year}/all?type=daily_treasury_yield_curve&field_tdr_date_value={year}&page&_format=csv"
TWSE_MARKET_STATISTICS = "https://www.twse.com.tw/rwd/zh/afterTrading/FMTQIK?date={date}&response=json"
TWSE_INDEX_SNAPSHOT = "https://openapi.twse.com.tw/v1/exchangeReport/MI_INDEX"
TWSE_BREADTH = "https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date={date}&type=MS&response=json"
TWSE_ALL_MARGIN = "https://www.twse.com.tw/exchangeReport/MI_MARGN?date={date}&selectType=ALL&response=json"
TWSE_ALL_QUOTES = "https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date={date}&type=ALLBUT0999&response=json"
TWSE_INSTITUTIONAL_AMOUNTS = "https://www.twse.com.tw/rwd/zh/fund/BFI82U?dayDate={date}&response=json&type=day"
TWSE_CREDIT_RISK = "https://www.twse.com.tw/rwd/zh/marginTrading/BFIJ3U_TREND?response=json&days=60"
TPEX_INDEX_SNAPSHOT = "https://www.tpex.org.tw/www/zh-tw/afterTrading/indexSummary?date=&response=json"
USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36"
US_MARKET_TIMEZONE = ZoneInfo("America/New_York")
US_CLOSE_SETTLE_TIME = dt.time(16, 15)

INDICES = [
    {"id": "twii", "name": "台灣加權指數", "region": "台灣", "symbol": "^TWII", "currency": "TWD"},
    {"id": "nikkei", "name": "日經 225", "region": "日本", "symbol": "^N225", "currency": "JPY"},
    {"id": "kospi", "name": "韓國綜合指數", "region": "韓國", "symbol": "^KS11", "currency": "KRW"},
    {"id": "dow", "name": "道瓊工業指數", "region": "美國", "symbol": "^DJI", "currency": "USD"},
    {"id": "nasdaq", "name": "Nasdaq 綜合指數", "region": "美國", "symbol": "^IXIC", "currency": "USD"},
    {"id": "nasdaq100", "name": "Nasdaq 100", "region": "美國", "symbol": "^NDX", "currency": "USD"},
    {"id": "sp500", "name": "S&P 500", "region": "美國", "symbol": "^GSPC", "currency": "USD"},
    {"id": "sox", "name": "費城半導體指數", "region": "美國", "symbol": "^SOX", "currency": "USD"},
    {"id": "russell2000", "name": "Russell 2000", "region": "美國", "symbol": "^RUT", "currency": "USD"},
    {"id": "vix", "name": "VIX 恐慌指數", "region": "美國・波動率", "symbol": "^VIX", "currency": "POINTS"},
    {"id": "oil", "name": "WTI 原油", "region": "商品", "symbol": "CL=F", "currency": "USD"},
    {"id": "brent", "name": "布蘭特原油", "region": "商品", "symbol": "BZ=F", "currency": "USD"},
]

DOLLAR_INDEX = {"id": "dxy", "name": "美元指數", "region": "匯市", "symbol": "DX-Y.NYB", "currency": "POINTS", "historyDays": 520}

CURRENCIES = [
    {"code": "USD", "name": "美元", "symbol": None, "mode": "identity"},
    {"code": "TWD", "name": "新台幣", "symbol": "TWD=X", "mode": "invert"},
    {"code": "JPY", "name": "日圓", "symbol": "JPY=X", "mode": "invert"},
    {"code": "EUR", "name": "歐元", "symbol": "EURUSD=X", "mode": "direct"},
    {"code": "GBP", "name": "英鎊", "symbol": "GBPUSD=X", "mode": "direct"},
    {"code": "CNY", "name": "人民幣", "symbol": "CNY=X", "mode": "invert"},
    {"code": "HKD", "name": "港幣", "symbol": "HKD=X", "mode": "invert"},
    {"code": "KRW", "name": "韓元", "symbol": "KRW=X", "mode": "invert"},
    {"code": "AUD", "name": "澳幣", "symbol": "AUDUSD=X", "mode": "direct"},
    {"code": "CAD", "name": "加幣", "symbol": "CAD=X", "mode": "invert"},
    {"code": "CHF", "name": "瑞士法郎", "symbol": "CHF=X", "mode": "invert"},
    {"code": "SGD", "name": "新加坡幣", "symbol": "SGD=X", "mode": "invert"},
]

TENORS = [
    ("1M", "1 個月", ("1 Mo", "1 Month")), ("1.5M", "1.5 個月", ("1.5 Month", "1.5 Mo")),
    ("2M", "2 個月", ("2 Mo", "2 Month")), ("3M", "3 個月", ("3 Mo", "3 Month")),
    ("4M", "4 個月", ("4 Mo", "4 Month")), ("6M", "6 個月", ("6 Mo", "6 Month")),
    ("1Y", "1 年", ("1 Yr", "1 Year")), ("2Y", "2 年", ("2 Yr", "2 Year")),
    ("3Y", "3 年", ("3 Yr", "3 Year")), ("5Y", "5 年", ("5 Yr", "5 Year")),
    ("7Y", "7 年", ("7 Yr", "7 Year")), ("10Y", "10 年", ("10 Yr", "10 Year")),
    ("20Y", "20 年", ("20 Yr", "20 Year")), ("30Y", "30 年", ("30 Yr", "30 Year")),
]


def number(value, digits=6):
    try:
        return round(float(value), digits)
    except (TypeError, ValueError):
        return None


def read_url(url, retries=3):
    for attempt in range(retries):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json,text/csv,*/*"})
            with urllib.request.urlopen(request, timeout=30) as response:
                return response.read()
        except Exception:
            if attempt + 1 == retries:
                raise
            time.sleep(1.5 * (attempt + 1))


def fetch_yahoo(symbol, range_period="1y", interval="1d"):
    url = YAHOO_CHART.format(urllib.parse.quote(symbol, safe=".-^="), interval, range_period)
    payload = json.loads(read_url(url))
    result = (payload.get("chart", {}).get("result") or [None])[0]
    if not result:
        raise RuntimeError("Yahoo Finance returned no chart result for {}".format(symbol))
    return result


def parse_yahoo_rows(result):
    timestamps = result.get("timestamp") or []
    quote = ((result.get("indicators") or {}).get("quote") or [{}])[0]
    offset = result.get("meta", {}).get("gmtoffset", 0) or 0
    timezone = dt.timezone(dt.timedelta(seconds=offset))
    rows = []
    for index, timestamp in enumerate(timestamps):
        def at(field, digits=6):
            values = quote.get(field) or []
            return number(values[index], digits) if index < len(values) else None

        close = at("close")
        if close is not None:
            rows.append({
                "date": dt.datetime.fromtimestamp(timestamp, timezone).strftime("%Y-%m-%d"),
                "open": at("open"), "high": at("high"), "low": at("low"), "close": close,
                "volume": at("volume", 0),
            })
    return rows


def completed_index_rows(config, rows, now=None):
    """Exclude a still-forming U.S. cash-index daily candle before 16:15 ET."""
    if not str(config.get("region", "")).startswith("美國") or not rows:
        return rows
    current = now or dt.datetime.now(dt.timezone.utc)
    if current.tzinfo is None:
        current = current.replace(tzinfo=dt.timezone.utc)
    market_now = current.astimezone(US_MARKET_TIMEZONE)
    if rows[-1]["date"] == market_now.date().isoformat() and market_now.time().replace(tzinfo=None) < US_CLOSE_SETTLE_TIME:
        return rows[:-1]
    return rows


def yahoo_quote_previous_close(result, latest_date):
    """Return Yahoo's prior close when the quote belongs to latest_date.

    Daily chart history can occasionally contain a null candle for the prior
    session.  The short-range quote metadata still carries the official
    previousClose used by Yahoo's own quote cards.
    """
    meta = result.get("meta", {}) if result else {}
    timestamp = meta.get("regularMarketTime")
    previous_close = number(meta.get("previousClose"))
    if timestamp is None or previous_close is None:
        return None
    offset = meta.get("gmtoffset", 0) or 0
    timezone = dt.timezone(dt.timedelta(seconds=offset))
    quote_date = dt.datetime.fromtimestamp(timestamp, timezone).strftime("%Y-%m-%d")
    return previous_close if quote_date == latest_date else None


def build_index(config, result, now=None, quote_result=None):
    rows = parse_yahoo_rows(result)
    rows = completed_index_rows(config, rows, now)
    if not rows:
        raise RuntimeError("No index rows for {}".format(config["symbol"]))
    for row in rows:
        if row.get("volume") is not None and row["volume"] <= 0:
            row["volume"] = None
    latest, previous = rows[-1], rows[-2] if len(rows) > 1 else rows[-1]
    previous_close = yahoo_quote_previous_close(quote_result, latest["date"])
    if previous_close is None:
        previous_close = previous["close"]
    change = latest["close"] - previous_close
    volume = latest.get("volume")
    if volume is not None and volume <= 0:
        volume = None
    item = {
        **config, "source": "Yahoo Finance", "asOf": latest["date"], "latest": latest["close"],
        "change": round(change, 4), "changePct": round(change / previous_close * 100, 4) if previous_close else None,
        "volume": volume,
        "week52Low": min((row.get("low") if row.get("low") is not None else row["close"]) for row in rows[-260:]),
        "week52High": max((row.get("high") if row.get("high") is not None else row["close"]) for row in rows[-260:]),
        "decimals": 2, "rows": rows[-int(config.get("historyDays") or 260):],
    }
    if str(config.get("region", "")).startswith("美國"):
        item["quoteBasis"] = "regular_close"
        item["quoteLabel"] = "正常盤收盤"
    return item


def parse_twse_market_turnovers(payload):
    fields = payload.get("fields") or []
    if "日期" not in fields or "成交金額" not in fields:
        return {}
    date_index, turnover_index = fields.index("日期"), fields.index("成交金額")
    result = {}
    for row in payload.get("data") or []:
        if max(date_index, turnover_index) >= len(row):
            continue
        parts = str(row[date_index]).split("/")
        if len(parts) != 3 or not all(part.isdigit() for part in parts):
            continue
        date = "{:04d}-{:02d}-{:02d}".format(int(parts[0]) + 1911, int(parts[1]), int(parts[2]))
        value = str(row[turnover_index]).replace(",", "")
        if value.isdigit():
            result[date] = int(value)
    return result


def parse_twse_market_closes(payload):
    fields = payload.get("fields") or []
    if "日期" not in fields or "發行量加權股價指數" not in fields:
        return {}
    date_index, close_index = fields.index("日期"), fields.index("發行量加權股價指數")
    result = {}
    for row in payload.get("data") or []:
        if max(date_index, close_index) >= len(row):
            continue
        parts = str(row[date_index]).split("/")
        close = market_number(row[close_index])
        if len(parts) == 3 and all(part.isdigit() for part in parts) and close is not None:
            result["{:04d}-{:02d}-{:02d}".format(int(parts[0]) + 1911, int(parts[1]), int(parts[2]))] = close
    return result


def compact_roc_date(value):
    text = str(value or "").strip()
    if len(text) != 7 or not text.isdigit():
        return None
    return "{:04d}-{}-{}".format(int(text[:3]) + 1911, text[3:5], text[5:7])


def market_number(value):
    try:
        return float(str(value).replace(",", "").strip())
    except (TypeError, ValueError):
        return None


def parse_twse_index_snapshot(payload):
    wanted = {
        "發行量加權股價指數": ("twii", "加權指數"),
        "電子工業類指數": ("electronics", "電子"),
        "金融保險類指數": ("finance", "金融"),
    }
    result = []
    for row in payload or []:
        config = wanted.get(row.get("指數"))
        latest = market_number(row.get("收盤指數"))
        change = market_number(row.get("漲跌點數"))
        change_pct = market_number(row.get("漲跌百分比"))
        as_of = compact_roc_date(row.get("日期"))
        if not config or latest is None or change is None or change_pct is None or not as_of:
            continue
        direction = -1 if str(row.get("漲跌") or "").strip() == "-" else 1
        result.append({
            "id": config[0], "name": config[1], "asOf": as_of, "latest": latest,
            "change": round(abs(change) * direction, 4),
            "changePct": round(abs(change_pct) * direction, 4),
            "source": "臺灣證券交易所",
        })
    return result


def parse_tpex_index_snapshot(payload):
    date = str((payload or {}).get("date") or "")
    as_of = "{}-{}-{}".format(date[:4], date[4:6], date[6:8]) if len(date) == 8 and date.isdigit() else None
    for table in (payload or {}).get("tables") or []:
        fields = table.get("fields") or []
        if "指數" not in fields or "收市指數" not in fields:
            continue
        name_index, latest_index = fields.index("指數"), fields.index("收市指數")
        change_index = fields.index("漲跌") if "漲跌" in fields else None
        pct_index = fields.index("漲跌幅度(%)") if "漲跌幅度(%)" in fields else None
        for row in table.get("data") or []:
            if row[name_index] != "櫃買指數" or change_index is None or pct_index is None:
                continue
            latest, change, change_pct = market_number(row[latest_index]), market_number(row[change_index]), market_number(row[pct_index])
            if latest is None or change is None or change_pct is None or not as_of:
                return []
            return [{
                "id": "otc", "name": "上櫃", "asOf": as_of, "latest": latest,
                "change": change, "changePct": change_pct, "source": "證券櫃檯買賣中心",
            }]
    return []


def apply_twse_market_turnover(item, payload, previous=None):
    previous_official = {
        row.get("date"): row.get("turnover")
        for row in (previous or {}).get("rows", [])
        if row.get("turnoverOfficial") and row.get("date")
    }
    previous_official.update(parse_twse_market_turnovers(payload))
    official_closes = parse_twse_market_closes(payload)
    known_dates = {row.get("date") for row in item.get("rows", [])}
    for date in sorted(official_closes):
        if date not in known_dates and (not item.get("rows") or date > item["rows"][-1].get("date", "")):
            item["rows"].append({"date": date, "open": None, "high": None, "low": None, "close": official_closes[date]})
    for row in item.get("rows", []):
        prior_turnover = previous_official.get(row.get("date"))
        row["turnover"] = prior_turnover
        row.pop("volume", None)
        row.pop("volumeOfficial", None)
        row.pop("turnoverOfficial", None)
        if prior_turnover is not None:
            row["turnoverOfficial"] = True
    latest = item.get("rows", [])[-1]
    previous_row = item.get("rows", [])[-2] if len(item.get("rows", [])) > 1 else latest
    item.pop("volume", None)
    item.pop("volumeLabel", None)
    item["turnover"] = latest.get("turnover")
    item["asOf"] = latest.get("date")
    item["latest"] = latest.get("close")
    item["change"] = round(latest.get("close", 0) - previous_row.get("close", 0), 4)
    item["changePct"] = round(item["change"] / previous_row.get("close") * 100, 4) if previous_row.get("close") else None
    item["turnoverLabel"] = "成交金額"
    item["source"] = "Yahoo Finance／臺灣證券交易所"
    return item


def backfill_twse_market_turnover(item, previous=None):
    previous_official = {
        row.get("date"): row.get("turnover")
        for row in (previous or {}).get("rows", [])
        if row.get("turnoverOfficial") and row.get("date") and row.get("turnover") is not None
    }
    months = sorted({row.get("date", "")[:7] for row in item.get("rows", []) if row.get("date")})
    for month in months:
        try:
            payload = json.loads(read_url(TWSE_MARKET_STATISTICS.format(date=month.replace("-", "") + "01")))
            previous_official.update(parse_twse_market_turnovers(payload))
        except Exception:
            continue

    for row in item.get("rows", []):
        row.pop("volume", None)
        row.pop("volumeOfficial", None)
        value = previous_official.get(row.get("date"))
        row["turnover"] = value
        if value is not None:
            row["turnoverOfficial"] = True
        else:
            row.pop("turnoverOfficial", None)
    latest = item.get("rows", [])[-1]
    item.pop("volume", None)
    item.pop("volumeLabel", None)
    item["turnover"] = latest.get("turnover")
    item["turnoverLabel"] = "成交金額"
    item["source"] = "Yahoo Finance／臺灣證券交易所"
    return item


def normalize_currency_rows(rows, mode):
    normalized = []
    for row in rows:
        close = number(row.get("close"))
        if close is None or close == 0:
            continue
        normalized.append({"date": row["date"], "usdPerUnit": round(1 / close if mode == "invert" else close, 8)})
    return normalized


def build_currency(config, result=None, today=None):
    if config["mode"] == "identity":
        date = today or dt.date.today().isoformat()
        rows = [{"date": date, "usdPerUnit": 1.0}]
    else:
        rows = normalize_currency_rows(parse_yahoo_rows(result), config["mode"])
    if not rows:
        raise RuntimeError("No currency rows for {}".format(config["code"]))
    return {"code": config["code"], "name": config["name"], "symbol": config["symbol"], "source": "Yahoo Finance" if config["symbol"] else "基準貨幣", "asOf": rows[-1]["date"], "usdPerUnit": rows[-1]["usdPerUnit"], "rows": rows[-260:]}


def build_currency_indices(currencies):
    """Create transparent base-100 currency-strength series from USD rates.

    These are comparable reference indexes, not exchange-traded ICE indexes.
    A higher value means the currency buys more USD than at the start of the
    retained window.
    """
    labels = {
        "EUR": "歐元相對美元指數", "JPY": "日圓相對美元指數", "GBP": "英鎊相對美元指數",
        "CHF": "瑞郎相對美元指數", "AUD": "澳幣相對美元指數", "CAD": "加幣相對美元指數",
        "KRW": "韓元相對美元指數",
    }
    result = []
    for item in currencies:
        if item.get("code") not in labels:
            continue
        rows = [row for row in item.get("rows", []) if row.get("usdPerUnit")]
        if not rows:
            continue
        base = float(rows[0]["usdPerUnit"])
        index_rows = [{"date": row["date"], "close": round(float(row["usdPerUnit"]) / base * 100, 4)} for row in rows]
        result.append({
            "id": item["code"].lower(), "code": item["code"], "name": labels[item["code"]],
            "currency": item["name"], "source": "Yahoo Finance 匯率換算（基準 100）",
            "asOf": index_rows[-1]["date"], "latest": index_rows[-1]["close"], "rows": index_rows,
        })
    return result


def parse_treasury_csv(content):
    reader = csv.DictReader(io.StringIO(content.decode("utf-8-sig") if isinstance(content, bytes) else content))
    results = []
    for source_row in reader:
        raw_date = source_row.get("Date") or source_row.get("NEW_DATE")
        if not raw_date:
            continue
        parsed_date = None
        for fmt in ("%m/%d/%Y", "%Y-%m-%d"):
            try:
                parsed_date = dt.datetime.strptime(raw_date.strip(), fmt).date().isoformat()
                break
            except ValueError:
                pass
        if not parsed_date:
            continue
        rates = {}
        for key, _, aliases in TENORS:
            value = next((source_row.get(alias) for alias in aliases if source_row.get(alias) not in (None, "")), None)
            parsed = number(value, 4)
            if parsed is not None:
                rates[key] = parsed
        if rates:
            results.append({"date": parsed_date, "rates": rates})
    return sorted(results, key=lambda row: row["date"])


def load_existing():
    try:
        with open(OUT_FILE, encoding="utf-8") as handle:
            return json.load(handle)
    except (OSError, ValueError):
        return {}


def by_key(rows, key):
    return {row.get(key): row for row in rows or []}


def parse_twse_breadth(payload, date):
    """Use the stock column, excluding warrants, ETFs and other securities."""
    if payload.get("stat") != "OK" or payload.get("date") != date.replace("-", ""):
        raise ValueError("TWSE breadth date mismatch or unavailable")
    for table in payload.get("tables", []):
        fields = table.get("fields") or []
        if "股票" not in fields or "類型" not in fields:
            continue
        column, label_column = fields.index("股票"), fields.index("類型")
        counts = {}
        for row in table.get("data", []):
            if len(row) <= max(column, label_column):
                continue
            for label, key in (("上漲", "advances"), ("下跌", "declines"), ("持平", "unchanged")):
                if str(row[label_column]).startswith(label):
                    value = str(row[column]).replace(",", "").strip()
                    match = re.fullmatch(r"(\d+)(?:\(\d+\))?", value)
                    if match:
                        counts[key] = int(match[1])
        if len(counts) == 3 and sum(counts.values()) > 0:
            return {"date": date, **counts}
    raise ValueError("TWSE stock breadth counts missing")


def parse_twse_market_margin(payload, date):
    """Read the TWSE market summary, not the per-security margin table."""
    if payload.get("stat") != "OK" or payload.get("date") != date.replace("-", ""):
        raise ValueError("TWSE market margin date mismatch or unavailable")
    expected = {
        "融資(交易單位)": ("marginBalanceLots", "marginDeltaLots"),
        "融券(交易單位)": ("shortBalanceLots", "shortDeltaLots"),
        "融資金額(仟元)": ("marginBalanceThousandTwd", "marginDeltaThousandTwd"),
    }
    for table in payload.get("tables", []):
        fields = table.get("fields") or []
        if not all(name in fields for name in ("項目", "前日餘額", "今日餘額")):
            continue
        label_idx, prev_idx, now_idx = (fields.index(name) for name in ("項目", "前日餘額", "今日餘額"))
        values = {}
        for row in table.get("data") or []:
            if len(row) <= max(label_idx, prev_idx, now_idx):
                continue
            keys = expected.get(str(row[label_idx]).strip())
            if not keys:
                continue
            try:
                previous = int(str(row[prev_idx]).replace(",", ""))
                current = int(str(row[now_idx]).replace(",", ""))
            except (TypeError, ValueError):
                continue
            if previous < 0 or current < 0:
                continue
            values[keys[0]] = current
            values[keys[1]] = current - previous
        if len(values) == 6:
            return {"date": date, **values}
    raise ValueError("TWSE market margin summary is incomplete")


def parse_twse_market_maintenance_ratio(margin_payload, quote_payload, date):
    """Estimate listed-market maintenance ratio from financed shares and closes.

    This is a market-level proxy, not the actual account-level ratio used by
    brokers. The latter includes each account's real loan principal, short
    positions, and collateral.
    """
    expected_date = date.replace("-", "")
    for payload, label in ((margin_payload, "margin"), (quote_payload, "quote")):
        if payload.get("stat") != "OK" or payload.get("date") != expected_date:
            raise ValueError("TWSE {} date mismatch or unavailable".format(label))

    margin_row = parse_twse_market_margin(margin_payload, date)
    margin_table = next((table for table in margin_payload.get("tables", [])
                         if "代號" in (table.get("fields") or [])
                         and "今日餘額" in (table.get("fields") or [])), None)
    quote_table = next((table for table in quote_payload.get("tables", [])
                        if "證券代號" in (table.get("fields") or [])
                        and "收盤價" in (table.get("fields") or [])), None)
    if not margin_table or not quote_table:
        raise ValueError("TWSE per-security margin or quote table missing")

    margin_fields, quote_fields = margin_table["fields"], quote_table["fields"]
    code_idx, balance_idx = margin_fields.index("代號"), margin_fields.index("今日餘額")
    quote_code_idx, close_idx = quote_fields.index("證券代號"), quote_fields.index("收盤價")
    closes = {}
    for row in quote_table.get("data", []):
        if len(row) <= max(quote_code_idx, close_idx):
            continue
        close = number(str(row[close_idx]).replace(",", ""))
        if close is not None and close > 0:
            closes[str(row[quote_code_idx]).strip()] = close

    total_balance_lots = covered_balance_lots = market_value_twd = 0
    for row in margin_table.get("data", []):
        if len(row) <= max(code_idx, balance_idx):
            continue
        code = str(row[code_idx]).strip()
        if not re.fullmatch(r"\d{4,6}", code):
            continue
        try:
            balance_lots = int(str(row[balance_idx]).replace(",", ""))
        except (TypeError, ValueError):
            continue
        if balance_lots <= 0:
            continue
        total_balance_lots += balance_lots
        close = closes.get(code)
        if close is not None:
            covered_balance_lots += balance_lots
            market_value_twd += balance_lots * 1000 * close

    coverage_pct = covered_balance_lots / total_balance_lots * 100 if total_balance_lots else 0
    financing_balance_twd = margin_row["marginBalanceThousandTwd"] * 1000
    if financing_balance_twd <= 0 or coverage_pct < 95:
        raise ValueError("TWSE listed-market margin data price coverage is incomplete")
    return {
        "maintenanceRatioEstimate": round(market_value_twd / financing_balance_twd * 100, 2),
        "maintenanceCoveragePct": round(coverage_pct, 2),
    }


def update_twse_market_margin(previous, trading_dates):
    dates = sorted(set(trading_dates))[-90:]
    old_rows = {row["date"]: row for row in (previous or {}).get("rows", []) if row.get("date") in dates}
    rows, failures = [], []
    for date in dates:
        if date in old_rows and date not in dates[-3:]:
            rows.append(old_rows[date])
            continue
        try:
            payload = json.loads(read_url(TWSE_ALL_MARGIN.format(date=date.replace("-", "")), retries=2))
            row = parse_twse_market_margin(payload, date)
            quote_payload = json.loads(read_url(TWSE_ALL_QUOTES.format(date=date.replace("-", "")), retries=2))
            row.update(parse_twse_market_maintenance_ratio(payload, quote_payload, date))
            rows.append(row)
        except (OSError, ValueError, KeyError, TypeError) as error:
            if date in old_rows:
                rows.append(old_rows[date])
            else:
                failures.append("{}: {}".format(date, error))
    if failures:
        print("TWSE market margin warnings: " + "; ".join(failures))
    return {
        "market": "TWSE", "name": "台灣上市大盤", "source": "臺灣證券交易所・信用交易統計",
        "sourceUrl": "https://www.twse.com.tw/zh/trading/margin/mi-margn.html",
        "asOf": rows[-1]["date"] if rows else None, "rows": rows,
    }


def parse_twse_credit_risk(payload):
    """Use the dashboard's whole-market ratio and displayed call-account count.

    The dashboard labels belowAccNum as 追繳戶數; callAccNum is a different
    series and must not be substituted. These figures cover TWSE + TPEx.
    """
    if payload.get("stat") != "OK" or not payload.get("data"):
        raise ValueError("TWSE credit risk data unavailable")
    anchor = dt.datetime.strptime(payload["date"], "%Y%m%d").date()
    if anchor > dt.datetime.now(ZoneInfo("Asia/Taipei")).date():
        raise ValueError("TWSE credit risk date is in the future")
    rows = {}
    for raw in payload["data"]:
        date = dt.datetime.strptime(raw["date"], "%Y%m%d").date()
        if raw["date"] != date.strftime("%Y%m%d") or date > anchor:
            raise ValueError("TWSE credit risk row date mismatch")
        ratio, accounts = raw.get("keepRate"), raw.get("belowAccNum")
        for value in (ratio, accounts):
            if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value < 0:
                raise ValueError("TWSE credit risk value missing or invalid")
        if ratio <= 0 or accounts != int(accounts) or date.isoformat() in rows:
            raise ValueError("TWSE credit risk ratio, count or date invalid")
        rows[date.isoformat()] = {
            "date": date.isoformat(), "maintenanceRatio": round(ratio, 2),
            "marginCallAccounts": int(accounts),
        }
    if max(rows) != anchor.isoformat():
        raise ValueError("TWSE credit risk latest date mismatch")
    return [rows[date] for date in sorted(rows)]


def update_twse_credit_risk(previous):
    rows = {row["date"]: row for row in (previous or {}).get("rows", [])}
    try:
        payload = json.loads(read_url(TWSE_CREDIT_RISK, retries=2))
        rows.update({row["date"]: row for row in parse_twse_credit_risk(payload)})
    except (OSError, ValueError, KeyError, TypeError) as error:
        print("TWSE credit risk warning: {}".format(error))
    recent = [rows[date] for date in sorted(rows)[-90:]]
    return {
        "market": "TWSE+TPEx", "source": "臺灣證券交易所・臺股儀表板",
        "sourceUrl": "https://www.twse.com.tw/dashboard/zh/credit/margin.html",
        "asOf": recent[-1]["date"] if recent else None, "rows": recent,
    }


def parse_twse_institutional_amounts(payload, date):
    """Parse the TWSE market-wide institutional trading-value summary (NTD)."""
    if payload.get("stat") != "OK" or payload.get("date") != date.replace("-", ""):
        raise ValueError("TWSE institutional amount date mismatch or unavailable")
    fields = payload.get("fields") or []
    if not all(name in fields for name in ("單位名稱", "買進金額", "賣出金額", "買賣差額")):
        raise ValueError("TWSE institutional amount fields are incomplete")
    label_idx, buy_idx, sell_idx, net_idx = (fields.index(name) for name in ("單位名稱", "買進金額", "賣出金額", "買賣差額"))
    values = {}
    for row in payload.get("data") or []:
        if len(row) <= max(label_idx, buy_idx, sell_idx, net_idx):
            continue
        label = str(row[label_idx]).strip()
        try:
            values[label] = tuple(int(str(row[index]).replace(",", "")) for index in (buy_idx, sell_idx, net_idx))
        except (TypeError, ValueError):
            continue
    required = ("自營商(自行買賣)", "自營商(避險)", "投信", "外資及陸資(不含外資自營商)", "合計")
    if any(label not in values for label in required):
        raise ValueError("TWSE institutional amount report is incomplete")
    dealer_proprietary, dealer_hedge = values[required[0]], values[required[1]]
    dealer = tuple(dealer_proprietary[index] + dealer_hedge[index] for index in range(3))
    foreign, trust, total = values[required[3]], values["投信"], values["合計"]
    return {
        "date": date,
        "foreignBuyTwd": foreign[0], "foreignSellTwd": foreign[1], "foreignNetTwd": foreign[2],
        "trustBuyTwd": trust[0], "trustSellTwd": trust[1], "trustNetTwd": trust[2],
        "dealerBuyTwd": dealer[0], "dealerSellTwd": dealer[1], "dealerNetTwd": dealer[2],
        "totalBuyTwd": total[0], "totalSellTwd": total[1], "totalNetTwd": total[2],
    }


def update_twse_institutional_amounts(previous, trading_dates):
    dates = sorted(set(trading_dates))[-90:]
    old_rows = {row["date"]: row for row in (previous or {}).get("rows", []) if row.get("date") in dates}
    rows, failures = [], []
    for date in dates:
        if date in old_rows and date not in dates[-3:]:
            rows.append(old_rows[date])
            continue
        try:
            url = TWSE_INSTITUTIONAL_AMOUNTS.format(date=date.replace("-", ""))
            rows.append(parse_twse_institutional_amounts(json.loads(read_url(url, retries=2)), date))
        except (OSError, ValueError, KeyError, TypeError) as error:
            if date in old_rows:
                rows.append(old_rows[date])
            else:
                failures.append("{}: {}".format(date, error))
    if failures:
        print("TWSE institutional amount warnings: " + "; ".join(failures))
    return {
        "market": "TWSE", "name": "上市大盤三大法人", "source": "臺灣證券交易所・三大法人買賣金額統計表",
        "sourceUrl": "https://www.twse.com.tw/zh/trading/foreign/bfi82u.html",
        "asOf": rows[-1]["date"] if rows else None, "rows": rows,
    }


def update_twse_breadth(previous, trading_dates):
    """Keep a fixed origin. Missing sessions break ADL until backfilled."""
    previous = previous or {}
    saved = by_key(previous.get("rows"), "date")
    # Never move an established origin when the price-history window expands.
    origin = previous.get("baseDate") or min(set(trading_dates) | set(saved), default="")
    dates = sorted(date for date in set(trading_dates) | set(saved) if date >= origin)
    if not dates:
        return previous
    refresh = set(dates[-3:])
    failures = []
    fetched = 0
    for date in dates:
        if date in saved and saved[date].get("advances") is not None and date not in refresh:
            continue
        try:
            url = TWSE_BREADTH.format(date=date.replace("-", ""))
            try:
                raw = read_url(url, retries=1)
            except Exception:
                # Some historical MS reports redirect; the full official daily
                # report contains the identical stock breadth table.
                raw = read_url(url.replace("type=MS", "type=ALLBUT0999"), retries=1)
            saved[date] = parse_twse_breadth(json.loads(raw), date)
        except Exception as error:
            failures.append(f"{date}: {error}")
        fetched += 1
        if fetched % 25 == 0:
            print(f"TWSE breadth fetched {fetched} sessions (through {date})", flush=True)
        time.sleep(.15)
    cumulative, complete, rows = 0, True, []
    for date in dates:
        row = saved.get(date, {"date": date, "advances": None, "declines": None, "unchanged": None}).copy()
        valid = all(type(row.get(key)) is int and row[key] >= 0 for key in ("advances", "declines", "unchanged"))
        complete = complete and valid
        row["netAdvances"] = row["advances"] - row["declines"] if valid else None
        if complete:
            cumulative += row["netAdvances"]
        row["adl"] = cumulative if complete else None
        rows.append(row)
    if failures:
        print("TWSE breadth warnings: " + "; ".join(failures))
    return {"market": "TWSE", "name": "台灣上市大盤", "source": "臺灣證券交易所・漲跌證券數合計（股票）",
            "sourceUrl": "https://www.twse.com.tw/zh/trading/historical/mi-index.html",
            "baseDate": dates[0], "asOf": next((row["date"] for row in reversed(rows) if row["advances"] is not None), None),
            "rows": rows}


def main(backfill_twse_turnover=False):
    from fetch_market_rankings import update_saved as update_rankings
    update_rankings()
    from fetch_credit_rankings import update_saved as update_credit_rankings
    update_credit_rankings()
    existing = load_existing()
    old_indices = by_key(existing.get("indices"), "id")
    old_currencies = by_key(existing.get("currencies"), "code")
    old_taiwan_highlights = by_key(existing.get("taiwanHighlights"), "id")
    indices, currencies, failures = [], [], []
    for config in INDICES:
        try:
            quote_result = fetch_yahoo(config["symbol"], "1d", "5m") if str(config.get("region", "")).startswith("美國") else None
            item = build_index(config, fetch_yahoo(config["symbol"]), quote_result=quote_result)
            if config["id"] == "twii":
                previous = old_indices.get(config["id"])
                if backfill_twse_turnover:
                    item = backfill_twse_market_turnover(item, previous)
                else:
                    date_key = item["asOf"][:7].replace("-", "") + "01"
                    official = json.loads(read_url(TWSE_MARKET_STATISTICS.format(date=date_key)))
                    item = apply_twse_market_turnover(item, official, previous)
            indices.append(item)
            print("updated index {}".format(config["symbol"]))
        except Exception as error:
            if config["id"] in old_indices:
                indices.append(old_indices[config["id"]])
            failures.append("{}: {}".format(config["symbol"], error))
    for config in CURRENCIES:
        try:
            result = fetch_yahoo(config["symbol"]) if config["symbol"] else None
            currencies.append(build_currency(config, result))
            print("updated currency {}".format(config["code"]))
        except Exception as error:
            if config["code"] in old_currencies:
                currencies.append(old_currencies[config["code"]])
            failures.append("{}: {}".format(config["code"], error))
    taiwan_highlights = []
    try:
        taiwan_highlights.extend(parse_twse_index_snapshot(json.loads(read_url(TWSE_INDEX_SNAPSHOT))))
        print("updated TWSE index snapshot")
    except Exception as error:
        taiwan_highlights.extend(item for key, item in old_taiwan_highlights.items() if key in {"twii", "electronics", "finance"})
        failures.append("TWSE index snapshot: {}".format(error))
    try:
        taiwan_highlights.extend(parse_tpex_index_snapshot(json.loads(read_url(TPEX_INDEX_SNAPSHOT))))
        print("updated TPEx index snapshot")
    except Exception as error:
        if old_taiwan_highlights.get("otc"):
            taiwan_highlights.append(old_taiwan_highlights["otc"])
        failures.append("TPEx index snapshot: {}".format(error))
    try:
        dollar_index = build_index(DOLLAR_INDEX, fetch_yahoo(DOLLAR_INDEX["symbol"], "2y"))
        print("updated dollar index {}".format(DOLLAR_INDEX["symbol"]))
    except Exception as error:
        dollar_index = existing.get("dollarIndex")
        failures.append("{}: {}".format(DOLLAR_INDEX["symbol"], error))
    # 美元本身永遠是 1 USD；補齊其他匯率共同涵蓋的交易日，讓 USD 交叉匯率也有完整走勢。
    currency_dates = sorted({row["date"] for item in currencies if item["code"] != "USD" for row in item.get("rows", [])})[-260:]
    usd = next((item for item in currencies if item["code"] == "USD"), None)
    if usd and currency_dates:
        usd["rows"] = [{"date": date, "usdPerUnit": 1.0} for date in currency_dates]
        usd["asOf"] = currency_dates[-1]
    try:
        raw = read_url(TREASURY_CSV.format(year=dt.date.today().year))
        treasuries = parse_treasury_csv(raw)[-90:]
        if not treasuries:
            raise RuntimeError("Treasury CSV contained no yield curve rows")
        print("updated Treasury yield curve")
    except Exception as error:
        treasuries = existing.get("treasuries") or []
        failures.append("Treasury: {}".format(error))
    if not indices or len(currencies) < 2 or not treasuries or not dollar_index:
        raise SystemExit("macro market data is incomplete: {}".format("; ".join(failures)))
    twii = next((item for item in indices if item["id"] == "twii"), {})
    breadth = update_twse_breadth(existing.get("marketBreadth"), [row["date"] for row in twii.get("rows", [])])
    market_margin = update_twse_market_margin(existing.get("marketMargin"), [row["date"] for row in twii.get("rows", [])])
    market_credit_risk = update_twse_credit_risk(existing.get("marketCreditRisk"))
    market_institutional = update_twse_institutional_amounts(existing.get("marketInstitutional"), [row["date"] for row in twii.get("rows", [])])
    payload = {
        "marketBreadth": breadth, "marketMargin": market_margin, "marketCreditRisk": market_credit_risk, "marketInstitutional": market_institutional,
        "updatedAt": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "indices": indices, "currencies": currencies,
        "taiwanHighlights": taiwan_highlights,
        "dollarIndex": dollar_index,
        "currencyIndices": build_currency_indices(currencies),
        "treasuryTenors": [{"key": key, "label": label} for key, label, _ in TENORS if any(key in row["rates"] for row in treasuries)],
        "treasuries": treasuries,
        "sources": {"indices": "Yahoo Finance", "taiwanHighlights": "臺灣證券交易所／證券櫃檯買賣中心", "currencies": "Yahoo Finance", "dollarIndex": "Yahoo Finance", "treasuries": "U.S. Department of the Treasury"},
    }
    encoded = json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n"
    with open(OUT_FILE, "w", encoding="utf-8") as handle:
        handle.write(encoded)
    print("wrote {} ({} indices, {} currencies, {} Treasury dates)".format(OUT_FILE, len(indices), len(currencies), len(treasuries)))
    if failures:
        print("warnings: {}".format("; ".join(failures)))


if __name__ == "__main__":
    main("--backfill-twse-turnover" in os.sys.argv[1:])
