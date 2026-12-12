"""Versioned API surface."""
from django.urls import path

from apps.routing.views import GeocodeView
from apps.trips.views import HealthView, PlanTripView
from apps.weather.views import CorridorWeatherView

urlpatterns = [
    path("health/", HealthView.as_view(), name="health"),
    path("geocode/", GeocodeView.as_view(), name="geocode"),
    path("trips/plan/", PlanTripView.as_view(), name="plan-trip"),
    path("weather/corridor/", CorridorWeatherView.as_view(), name="corridor-weather"),
]
