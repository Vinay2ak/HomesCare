"""One spelling for each city, and its state, so that prices can be compared by place."""

import re

# The cities whose state is known without asking.
_CITIES = {
    "Andhra Pradesh": "Guntur, Kakinada, Kurnool, Nellore, Tirupati, Vijayawada, Visakhapatnam",
    "Assam": "Dibrugarh, Guwahati, Silchar",
    "Bihar": "Bhagalpur, Gaya, Muzaffarpur, Patna",
    "Chandigarh": "Chandigarh",
    "Chhattisgarh": "Bhilai, Raipur",
    "Delhi": "Delhi",
    "Goa": "Margao, Panaji, Vasco da Gama",
    "Gujarat": "Ahmedabad, Anand, Bhavnagar, Gandhinagar, Jamnagar, Rajkot, Surat, Vadodara",
    "Haryana": "Ambala, Faridabad, Gurugram, Hisar, Karnal, Panchkula, Panipat, Rohtak, Sonipat",
    "Himachal Pradesh": "Dharamshala, Shimla, Solan",
    "Jammu and Kashmir": "Jammu, Srinagar",
    "Jharkhand": "Bokaro, Dhanbad, Jamshedpur, Ranchi",
    "Karnataka": "Belagavi, Bengaluru, Hubballi, Kalaburagi, Mangaluru, Mysuru",
    "Kerala": "Kannur, Kochi, Kollam, Kottayam, Kozhikode, Thiruvananthapuram, Thrissur",
    "Madhya Pradesh": "Bhopal, Gwalior, Indore, Jabalpur, Ujjain",
    "Maharashtra": "Amravati, Kalyan, Kolhapur, Mumbai, Nagpur, Nashik, Navi Mumbai, Palghar, "
    "Pimpri-Chinchwad, Pune, Sangli, Satara, Solapur, Thane, Vasai-Virar",
    "Odisha": "Bhubaneswar, Cuttack, Puri, Rourkela, Sambalpur",
    "Puducherry": "Puducherry",
    "Punjab": "Amritsar, Bathinda, Jalandhar, Ludhiana, Mohali, Patiala",
    "Rajasthan": "Ajmer, Alwar, Bikaner, Jaipur, Jodhpur, Kota, Udaipur",
    "Tamil Nadu": "Chennai, Coimbatore, Erode, Madurai, Salem, Tiruchirappalli, Tirunelveli, "
    "Tiruppur, Vellore",
    "Telangana": "Hyderabad, Karimnagar, Khammam, Nizamabad, Secunderabad, Warangal",
    "Tripura": "Agartala",
    "Uttar Pradesh": "Agra, Aligarh, Ayodhya, Bareilly, Ghaziabad, Gorakhpur, Greater Noida, "
    "Jhansi, Kanpur, Lucknow, Mathura, Meerut, Moradabad, Noida, Prayagraj, Varanasi",
    "Uttarakhand": "Dehradun, Haridwar, Haldwani, Rishikesh, Roorkee",
    "West Bengal": "Asansol, Durgapur, Howrah, Kolkata, Siliguri",
}
_MORE_STATES = (
    "Andaman and Nicobar Islands", "Arunachal Pradesh",
    "Dadra and Nagar Haveli and Daman and Diu", "Ladakh", "Lakshadweep", "Manipur", "Meghalaya",
    "Mizoram", "Nagaland", "Sikkim",
)
_OTHER_NAMES = {
    "Allahabad": "Prayagraj", "Bangalore": "Bengaluru", "Baroda": "Vadodara",
    "Belgaum": "Belagavi", "Bombay": "Mumbai", "Calcutta": "Kolkata", "Calicut": "Kozhikode",
    "Cochin": "Kochi", "Gulbarga": "Kalaburagi", "Gurgaon": "Gurugram", "Hubli": "Hubballi",
    "Madras": "Chennai", "Mangalore": "Mangaluru", "Mysore": "Mysuru", "Nasik": "Nashik",
    "New Delhi": "Delhi", "Panjim": "Panaji", "Pimpri": "Pimpri-Chinchwad",
    "Chinchwad": "Pimpri-Chinchwad", "Pondicherry": "Puducherry", "Poona": "Pune",
    "SAS Nagar": "Mohali", "Simla": "Shimla", "Trichy": "Tiruchirappalli",
    "Trivandrum": "Thiruvananthapuram", "Vasai": "Vasai-Virar", "Virar": "Vasai-Virar",
    "Vijaywada": "Vijayawada", "Vizag": "Visakhapatnam",
}  # fmt: skip
_OTHER_STATES = {
    "J&K": "Jammu and Kashmir", "NCT of Delhi": "Delhi", "New Delhi": "Delhi",
    "Orissa": "Odisha", "Pondicherry": "Puducherry", "Tamilnadu": "Tamil Nadu",
    "Uttaranchal": "Uttarakhand", "UP": "Uttar Pradesh", "MP": "Madhya Pradesh",
}  # fmt: skip


def _key(name: str) -> str:
    """"Navi-Mumbai " and "navi mumbai" are the same place."""
    return re.sub(r"[\W_]+", "", name.casefold().replace("&", "and"))


_STATE_OF = {city: state for state, names in _CITIES.items() for city in names.split(", ")}
_CITY_BY_KEY = {_key(city): city for city in _STATE_OF} | {
    _key(other): city for other, city in _OTHER_NAMES.items()
}
_STATE_BY_KEY = {_key(state): state for state in (*_CITIES, *_MORE_STATES)} | {
    _key(other): state for other, state in _OTHER_STATES.items()
}


def find_city(name: str) -> tuple[str, str | None]:
    """Its usual spelling and its state, or a tidied name and None if it is not listed."""
    if city := _CITY_BY_KEY.get(_key(name)):
        return city, _STATE_OF[city]
    return " ".join(name.split()).title(), None


def find_state(name: str) -> str | None:
    return _STATE_BY_KEY.get(_key(name))
